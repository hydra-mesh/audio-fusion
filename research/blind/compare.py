"""Compare two blind batch separators on the table audit inputs."""
from collections import Counter
from pathlib import Path
import re
import subprocess
import tempfile

import numpy as np
from scipy import signal
from scipy.io import wavfile
from ssspy.bss.ilrma import GaussILRMA
from ssspy.bss.iva import AuxLaplaceIVA

from research.table import check as table


def separate(tracks, method):
    """Project both sources onto their closest microphone by relative energy."""
    _, _, x = signal.stft(tracks, nperseg=1024, noverlap=768)
    y = method(x, n_iter=30)
    # Back-project each component to both microphones.
    images = np.linalg.inv(method.demix_filter).transpose(1, 2, 0)[..., None] * y
    energy = np.sum(abs(images)**2, axis=(-2, -1))
    fraction = energy[0] / energy.sum(axis=0)
    order = np.argsort(-fraction)
    _, out = signal.istft(images[np.arange(2), order], nperseg=1024, noverlap=768)
    return out[:, :len(tracks[0])]


def chunks(tracks):
    """Process two-second windows independently and crossfade half a second."""
    size, overlap = 2 * table.rate, table.rate // 2
    ramp = np.linspace(0, 1, overlap)
    out = np.empty_like(tracks)
    for start in range(0, out.shape[1], size - overlap):
        stop = min(start + size, out.shape[1])
        block = np.stack([track[start:stop] for track in tracks])
        padded = np.pad(block, ((0, 0), (0, size - block.shape[1])))
        pair = separate(padded, AuxLaplaceIVA(scale_restoration=False))
        if start:
            old = out[:, start:start+overlap]
            pair[:, :overlap] = old * (1-ramp) + pair[:, :overlap] * ramp
        out[:, start:stop] = pair[:, :stop-start]
        if stop == out.shape[1]:
            break
    return out


def run(folder):
    """Decode both outputs for each pair and score using fixed seat labels."""
    files = []
    for j in [1, 3, 4]:
        (a, wa), (b, wb) = [table.speech(t, i) for i, t in enumerate(table.pairs[j])]
        rng = np.random.default_rng(411+j)
        noise = table.ambience(j % 2, rng)
        tracks = np.asarray(table.room(a, b, noise, 0, rng), dtype='<f4').astype(np.float64)
        for name, method in [
            ('Chunked', None),
            ('AuxIVA', AuxLaplaceIVA(scale_restoration=False)),
            ('ILRMA', GaussILRMA(n_basis=2, rng=np.random.default_rng(0), scale_restoration=False)),
        ]:
            out = chunks(tracks) if method is None else separate(tracks, method)
            assert out.shape == (2, table.n) and np.isfinite(out).all()
            for seat, track, ref in zip('AB', out, [wa, wb]):
                path = folder / f'{j}-{name}-{seat}.wav'
                wavfile.write(path, table.rate, np.rint(track.clip(-1, 1)*32767).astype('<i2'))
                files.append((path, ref))

    cli, model = table.args.decode
    subprocess.run([cli, '-m', model, '-l', 'en', '-t', '2', '-ng', '-nt', '-otxt', '-nf',
                    '-bs', '1', '-bo', '1', '-tp', '0', *[p for p, _ in files]],
                   check=True, stdout=subprocess.DEVNULL)
    for path, ref in files:
        text = Path(str(path)+'.txt').read_text().lower().strip()
        hits = list((Counter(ref) & Counter(re.findall('[a-z0-9]+', text))).elements())
        print(path.stem, f'{len(hits)}/{len(ref)}', ' '.join(hits) or '-', text, sep=' | ')


if __name__ == '__main__':
    table.args = table.parser.parse_args()
    if not table.args.decode:
        table.parser.error('--decode CLI MODEL is required')
    with tempfile.TemporaryDirectory() as work:
        run(Path(work))
