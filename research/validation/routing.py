"""Measure quiet-seat recognition when unfocused blocks go only to main."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
import soundfile as sf

from heldout import PAIRS, recognition as protocol


def render(folder, args):
    """Reuse the replay and silence B at exactly the unfocused timestamps."""
    jobs = []
    for i, (left, right) in enumerate(PAIRS):
        j = i % 2
        a, _ = protocol.utterance(args.root, left, 8000, .055)
        b, words = protocol.utterance(args.root, right, 8000 + [10720, 16960][j], .026)
        for condition, source in [('both', a), ('soloB', 0*a)]:
            for seat, track in zip('ab', protocol.room(source, b, 621+j, hard=bool(j))):
                track.tofile(folder/seat)
            subprocess.run(['node', Path(protocol.__file__).with_name('replay.mjs'),
                            folder, '2', *args.dist], check=True)
            for build in range(2):
                prefix = f'{build}-split'
                flags = json.loads((folder/(prefix+'.json')).read_text())
                pcm = np.fromfile(folder/(prefix+'b'), '<f4').reshape(-1, 320)
                assert len(flags) == len(pcm)
                active = np.array(['b' in seats for _, _, seats in flags])
                pcm[~active] = 0
                path = folder / f'{i}-{condition}-{build}.wav'
                sf.write(path, np.rint(pcm.ravel()*32767).astype('<i2'), protocol.rate)
                jobs.append((path, words, active.sum()))
    return jobs


def run(folder, args):
    """Decode distinct quiet-seat waveforms with the shared Whisper settings."""
    jobs = render(folder, args)
    files = {path.read_bytes(): path for path, _, _ in jobs}
    cli, model = args.decode
    subprocess.run([cli, '-m', model, '-l', 'en', '-t', '2', '-ng', '-nt', '-otxt', '-nf',
                    '-bs', '1', '-bo', '1', '-tp', '0', *files.values()],
                   check=True, stdout=subprocess.DEVNULL)
    for path, ref, blocks in jobs:
        text = Path(str(files[path.read_bytes()])+'.txt').read_text().lower().strip()
        hits = list((Counter(ref) & Counter(re.findall('[a-z0-9]+', text))).elements())
        print(path.stem, blocks, f'{len(hits)}/{len(ref)}', ' '.join(hits) or '-', text, sep=' | ')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('dist', nargs=2, type=Path)
    parser.add_argument('--decode', nargs=2, required=True)
    with TemporaryDirectory() as work:
        run(Path(work), parser.parse_args())
