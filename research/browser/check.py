"""Measure browser SepFormer on the same D&D take as the offline ONNX check."""
from collections import Counter
import hashlib
from pathlib import Path
import re
import subprocess as sp
from tempfile import TemporaryDirectory

import numpy as np
from scipy.io import wavfile

from research.neural import compare as neural
from research.table import check as table


class Browser:
    """Expose the browser output through the same interface as the CPU session."""

    def __init__(self, folder):
        self.folder = folder

    def run(self, names, data):
        assert names == ['sources'] and data['mixture'].shape == (1, table.n)
        sp.run(['node', Path(__file__).with_name('sepformer.mjs'), table.args.ort,
                table.args.graph, self.folder], check=True, timeout=600)
        return [np.fromfile(self.folder/'sources.raw', '<f4').reshape(1, table.n, 2)]


def compare(folder):
    """Decode both browser outputs using the same seat assignment and greedy settings."""
    if hashlib.sha256(table.args.graph.read_bytes()).hexdigest() != neural.SHA256:
        raise ValueError('Unexpected graph digest')
    (a, wa), (b, wb) = [table.speech(t, i) for i, t in enumerate(table.pairs[3])]
    rng = np.random.default_rng(414)
    tracks = np.asarray(table.room(a, b, table.ambience(1, rng), 0, rng), dtype='<f4')
    sources = neural.separate(Browser(folder), tracks, folder)
    paths = [folder/'A.wav', folder/'B.wav']
    for path, track in zip(paths, sources):
        wavfile.write(path, table.rate, np.rint(track*32767).astype('<i2'))
    cli, model = table.args.decode
    sp.run([cli, '-m', model, '-l', 'en', '-t', '2', '-ng', '-nt', '-otxt', '-nf',
            '-bs', '1', '-bo', '1', '-tp', '0', *paths], check=True, stdout=sp.DEVNULL)
    for path, ref in zip(paths, [wa, wb]):
        text = Path(str(path)+'.txt').read_text().lower().strip()
        hits = list((Counter(ref) & Counter(re.findall('[a-z0-9]+', text))).elements())
        print(path.stem, f'{len(hits)}/{len(ref)}', ' '.join(hits) or '-', text, sep=' | ')


if __name__ == '__main__':
    table.parser.add_argument('--graph', required=True, type=Path)
    table.parser.add_argument('--ort', required=True, type=Path)
    table.args = table.parser.parse_args()
    if not table.args.decode:
        table.parser.error('--decode CLI MODEL is required')
    with TemporaryDirectory() as work:
        compare(Path(work))
