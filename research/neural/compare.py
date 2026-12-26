"""Offline separation of the public equal mix using a pinned ONNX graph."""
from collections import Counter
import hashlib
from pathlib import Path
import re
import subprocess
import tempfile

import numpy as np
import onnxruntime as ort
from scipy.io import wavfile

from research.table import check as table

SHA256 = '759a0326c99b6fc695bebb7ac9c8037c3d15d44ecf277c07d8d6edfb44db0084'


def load(path):
    """Check graph bytes before loading on two CPU threads."""
    graph = path.read_bytes()
    if hashlib.sha256(graph).hexdigest() != SHA256:
        raise ValueError('Unexpected ONNX digest')
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    return ort.InferenceSession(graph, opts, providers=['CPUExecutionProvider'])


def separate(session, tracks, folder):
    """Assign separated signals to microphones by absolute correlation."""
    for name, x in zip('ab', tracks):
        x.tofile(folder / (name+'.raw'))
    subprocess.run(['node', table.here/'render.mjs', folder], check=True)
    mix = np.fromfile(folder/'raw0.raw', '<f4')
    sources = session.run(['sources'], {'mixture': mix[None, :]})[0][0].T
    assert sources.shape == (2, table.n) and np.isfinite(sources).all()
    scores = abs(np.corrcoef([*tracks, *sources])[:2, 2:])
    if scores.trace() < scores[:, ::-1].trace():
        sources = sources[::-1]
    return sources * (.95 / np.maximum(abs(sources).max(axis=1, keepdims=True), 1e-8))


def run(folder):
    """Use table pair IDs, reference texts and decoder settings unchanged."""
    session = load(table.args.graph)
    files = []
    for j in [1, 3, 4]:
        (a, wa), (b, wb) = [table.speech(t, i) for i, t in enumerate(table.pairs[j])]
        rng = np.random.default_rng(411+j)
        noise = table.ambience(j % 2, rng)
        tracks = np.asarray(table.room(a, b, noise, 0, rng), dtype='<f4')
        outputs = separate(session, tracks, folder)
        for seat, track, ref in zip('AB', outputs, [wa, wb]):
            path = folder / f'{j}-{seat}.wav'
            wavfile.write(path, table.rate, np.rint(track*32767).astype('<i2'))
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
    table.parser.add_argument('--graph', required=True, type=Path)
    table.args = table.parser.parse_args()
    if not table.args.decode:
        table.parser.error('--decode CLI MODEL is required')
    with tempfile.TemporaryDirectory() as work:
        run(Path(work))
