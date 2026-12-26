"""Publish counts and 1-based reference positions only."""
from collections import Counter
import csv
import json
from pathlib import Path
import re
import sys
import numpy as np

directory, *modes = sys.argv[1:]
root = Path(directory)
flags_only = '--flags' in modes
if flags_only:
    modes.remove('--flags')


def words(text):
    return re.findall(r'[^\W_]+', text.casefold())


def track(prefix, mode, seat):
    channel = 'sum' if mode in ('mixed', 'equal', 'adaptive') else seat
    return root / f'{prefix}-{mode}-{channel}'


def recognized(prefix, mode, seat):
    return Counter(words(track(prefix, mode, seat).with_suffix('.wav.txt').read_text()))


def positions(tokens, counts):
    result = []
    remaining = counts.copy()
    for i, token in enumerate(tokens, 1):
        if remaining[token]:
            result.append(str(i))
            remaining[token] -= 1
    return ','.join(result) or '-'


def activity(name, seat, n):
    x = np.fromfile(root / f'{name}-{seat}.dry', dtype=np.float32)
    y = np.pad(x, (0, n*320-len(x))).reshape(n, 320)
    return np.mean(y*y, axis=1) > np.mean(x*x)*.04


def sisdr(name, mode, seat):
    y = np.fromfile(track(name+'-ab', mode, seat).with_suffix('.pcm'), dtype=np.float32).astype(float)
    ref = np.fromfile(root / f'{name}-{seat}.dry', dtype=np.float32).astype(float)
    n = len(y)//320
    mask = (activity(name, 'a', n) & activity(name, 'b', n)).repeat(320)
    x = np.pad(ref, (0, len(y)-len(ref)))[mask]
    y = y[mask]
    x -= x.mean()
    y -= y.mean()
    projected = x * np.sum(x*y)/np.sum(x*x)
    return f'{10*np.log10(np.sum(projected**2)/np.sum((y-projected)**2)):.2f}'


def detection(name, mode):
    frames = json.loads((root / f'{name}-ab-{mode}.json').read_text())
    speech, overlap = np.array([f[:2] for f in frames]).T
    pair = np.array([set(f[2]) == {'a', 'b'} for f in frames])
    a, b = [activity(name, seat, len(frames)) for seat in 'ab']
    both = a & b
    single = a ^ b
    aligned = (both & pair).sum() if mode != 'mixed' else '-'
    elsewhere = (overlap & ~pair).sum() if mode != 'mixed' else '-'
    return [name, mode, (a | b).sum(), ((a | b) & speech).sum(),
            both.sum(), (both & overlap).sum(), aligned,
            single.sum(), (single & overlap).sum(), elsewhere]


out = csv.writer(sys.stdout, delimiter='\t', lineterminator='\n')
if not flags_only:
    out.writerow('case seat mode exclusive solo both retained sisdr_db solo_positions both_positions'.split())
flags = csv.writer(sys.stderr, delimiter='\t', lineterminator='\n')
flags.writerow('case mode active speech_hit simultaneous overlap_hit pair_hit single false_overlap other_pair'.split())
for name in ['nl2', 'nl3', 'en2', 'en3']:
    refs = json.loads((root / f'{name}.json').read_text())
    for mode in modes:
        if mode not in ('near', 'equal', 'adaptive'):
            flags.writerow(detection(name, mode))
        if flags_only:
            continue
        for i, seat in enumerate('ab'):
            excluded = set(words(refs[1-i]['reference']))
            tokens = words(refs[i]['reference'])
            exclusive = Counter(w for w in tokens if w not in excluded)
            solo = exclusive & recognized(name+'-'+seat, mode, seat)
            both = exclusive & recognized(name+'-ab', mode, seat)
            out.writerow([name, seat, mode, exclusive.total(), solo.total(), both.total(),
                          (solo & both).total(), sisdr(name, mode, seat),
                          positions(tokens, solo), positions(tokens, both)])
