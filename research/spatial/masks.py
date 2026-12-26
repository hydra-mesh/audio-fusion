"""Generate disposable builds for the fixed mask comparison, leaving dist intact."""
import argparse
from pathlib import Path
import shutil


def variants(folder):
    source = Path('dist/speech.js').read_text()
    original = 'Math.sqrt(local / (p + 1e-12)) * Math.sqrt(mask)'
    if source.count(original) != 1:
        raise ValueError('Expected the documented TypeScript build')
    for name, gain in [('root','Math.sqrt(share)'), ('power','share'), ('cap','Math.min(1, 2 * share)')]:
        target = folder / name
        shutil.copytree('dist',target)
        replacement = 'Math.sqrt(local / (p + 1e-12)) * '+gain
        (target/'speech.js').write_text(source.replace(original,replacement))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    variants(parser.parse_args().folder)
