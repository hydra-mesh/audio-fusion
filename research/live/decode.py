"""Run whisper.cpp once per language and mode. Use a clean scratch directory."""
import hashlib
from pathlib import Path
import subprocess
import sys
import wave
import numpy as np

directory, cli, model, *modes = sys.argv[1:]
if hashlib.sha256(Path(model).read_bytes()).hexdigest() != '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe':
    raise ValueError('Expected multilingual ggml-base.bin')
for mode in modes:
    found = False
    for language in ['nl', 'en']:
        files = []
        for path in sorted(Path(directory).glob(f'{language}*-{mode}-*.pcm')):
            _, take, _, seat = path.stem.split('-')
            if seat != 'sum' and seat not in take:
                continue
            x = np.fromfile(path, dtype=np.float32)
            assert np.isfinite(x).all()
            wav = str(path.with_suffix('.wav'))
            with wave.open(wav, 'wb') as out:
                out.setparams((1, 2, 16000, 0, 'NONE', ''))
                out.writeframes(np.rint(np.clip(x, -1, 1)*32767).astype('<i2').tobytes())
            files.append(wav)
        if not files:
            continue
        found = True
        subprocess.run([cli, '-m', model, '-l', language, '-t', '2', '-ng', '-nt',
                        '-otxt', '-nf', '-bs', '1', '-bo', '1', '-tp', '0', *files], check=True)
    if not found:
        raise ValueError(f'No nl or en tracks for {mode}')
