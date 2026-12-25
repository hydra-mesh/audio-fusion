"""Generate two independent synthetic trials. No user audio or network access."""
import argparse
from collections import Counter
import hashlib
import io
import itertools
from pathlib import Path
import re
import subprocess as sp
import sys
import tempfile
import warnings

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

trials = [
    ('the little dog ran across the garden', 'please bring coffee before lunch'),
    ('we found seven boxes under my desk', 'blue birds fly above tall trees')
]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('cli')
parser.add_argument('model')
parser.add_argument('--overlap', action='store_true',
                    help='audit retained words with simultaneous and staggered starts')
args = parser.parse_args()
here = Path(__file__).parent
n = 16000 * 5


def speech(words, voice):
    """Synthesize one normalized five-second track with a 500 ms lead-in."""
    raw = sp.check_output(['espeak-ng', *(['-D'] if args.overlap else []), '-s', '145', '-v', voice, '--stdout', words])
    with warnings.catch_warnings():
        warnings.filterwarnings('ignore', 'Reached EOF prematurely')
        rate, sound = wavfile.read(io.BytesIO(raw))
    s = resample_poly(sound.astype(float), 16000, rate)
    s = s / np.max(abs(s))
    return np.pad(s, (8000, n - 8000 - len(s)))


def edit(ref, hyp):
    """Return edit cost, deletions and insertions for a word sequence."""
    # Tuple ordering breaks cost ties by minimizing deletions, then insertions.
    row = [(i, 0, i) for i in range(len(hyp)+1)]
    for j, r in enumerate(ref):
        prev, row = row, [(j+1, j+1, 0)]
        for i, h in enumerate(hyp):
            e, d, a = prev[i]
            f, g, k = prev[i+1]
            x, y, z = row[i]
            row.append(min((e+(h != r),d,a), (f+1,g+1,k), (x+1,y,z+1)))
    return row[-1]


def retained(reference, words):
    """Match exact tokens up to their multiplicity in reference order."""
    remaining = Counter(words)
    for word in reference:
        if remaining[word]:
            remaining[word] -= 1
            yield word


def generate(tmp):
    """Render each microphone pair once, then export paths for one decoder run."""
    cases = ['A', 'B', 'AB', 'ABlate'] if args.overlap else ['A', 'B', 'AB', 'noise']
    modes = ['left', 'right', 'equal', 'adaptive'] if args.overlap else [
        'left', 'right', 'naive', 'equal', 'adaptive', 'pre', 'post'
    ]
    for number, (a, b) in enumerate(trials):
        main = speech(a, 'en-us') * .64
        quiet = speech(b, 'en+f3') * .24
        rng = np.random.default_rng(180+number)
        t = np.arange(n)/16000
        noises = [rng.normal(0,.004,n) + .006*np.sin(2*np.pi*hz*t) for hz in [90,110]]
        for case in cases:
            name = f'{number}-{case}'
            x, y = main * ('A' in case), quiet * ('B' in case)
            if case == 'ABlate':
                # The louder speaker interrupts B one second into the sentence.
                # Leave space for cross-feed, echo and the right mic's offset.
                assert not x[-(16000 + 64 + 320 + 640):].any()
                x = np.roll(x, 16000)
            stems = [x + .16*np.roll(y,64), .18*np.roll(x,48) + y]
            for i, side in enumerate(['left','right']):
                signal = stems[i] + .10*np.roll(stems[i],320) + noises[i]
                if i:
                    signal = np.pad(signal[:-640], (640,0))
                signal.astype('<f4').tofile(tmp/f'{name}-{side}.raw')
            sp.run(['node',here/'mix.mjs',tmp,name], check=True)
            for mode in modes:
                data = np.fromfile(tmp/f'{name}-{mode}.raw',dtype='<f4')
                assert len(data) == n and np.isfinite(data).all() and np.max(abs(data)) <= 1
                path = tmp/f'{name}-{mode}.wav'
                wavfile.write(path,16000,np.rint(data*32767).astype('<i2'))
                refs = [a.split() if 'A' in case else [], b.split() if 'B' in case else []]
                # Linear projection near direct path, as a diagnostic only
                def level(stem):
                    responses = [np.dot(data, np.roll(stem, delay)) for delay in [0,48,64,640,688,256,304,320]]
                    return round(20*np.log10(max(responses)/np.dot(stem,stem)),1)
                yield path, refs, level(x) if 'A' in case else '', level(quiet) if 'B' in case else ''


with tempfile.TemporaryDirectory() as folder:
    rows = list(generate(Path(folder)))
    sp.run([args.cli,'-m',args.model,'-l','en','-t','2','-ng','-nt','-otxt','-nf','-bs','1','-bo','1','-tp','0',
            *[str(row[0]) for row in rows]], check=True, stdout=sys.stderr)
    if args.overlap:
        print('id', 'A_retained', 'B_retained', 'hypothesis', 'pcm16_sha256', sep='\t')
    else:
        print('id\twords\terrors\tdel\tins\tduplicate_excess\tA_hits\tB_hits\tA_dB\tB_dB\thypothesis')
    for path, refs, al, bl in rows:
        words = re.findall('[a-z0-9]+',Path(str(path)+'.txt').read_text().lower())
        assert set(refs[0]).isdisjoint(refs[1])
        matched = [list(retained(r, words)) for r in refs]
        if args.overlap:
            digest = hashlib.sha256(wavfile.read(path)[1].tobytes()).hexdigest()
            print(path.stem, *map(' '.join, matched), ' '.join(words), digest, sep='\t')
            continue
        ref = refs[0]+refs[1]
        cost = min(edit(a+b,words) for a,b in itertools.permutations(refs))
        hits = list(map(len, matched))
        dup = sum(max(0,c-max(1,ref.count(w))) for w,c in Counter(words).items())
        print(path.stem,len(ref),*cost,dup,*hits,al,bl,' '.join(words),sep='\t')
