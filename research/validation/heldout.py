"""Replay a fixed third set of readers with the existing recognition protocol."""
import argparse
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'generalization'))
import recognition

PAIRS = [
    ('251-118436-0001', '2803-154320-0002'),
    ('2902-9006-0000', '3000-15664-0000'),
    ('3081-166546-0003', '3170-137482-0014'),
]


def run(args):
    """Use the original two room presets in order, repeating mild for pair 3."""
    for start in range(0, len(PAIRS), 2):
        recognition.examples = PAIRS[start:start+2]
        print('Batch', start // 2, recognition.examples, flush=True)
        with TemporaryDirectory() as folder:
            recognition.run(args, Path(folder))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('dist', nargs=2, type=Path)
    parser.add_argument('--decode', nargs=2, required=True)
    run(parser.parse_args())
