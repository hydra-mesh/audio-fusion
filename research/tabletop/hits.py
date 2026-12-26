"""Measure seat-specific lexical hits, even when both seats share a mono block."""
import re
import sys
from pathlib import Path

root = Path(sys.argv[1])
print('scene','mode','seat','hits','total','matched','missing',sep='\t')
for scene in ['busy','quiet','dice','fan','dog','overlap']:
    for mode in ['near','equal','adaptive','mixed','mask','hybrid']:
        for seat, line in [('a','mijn beurt ik rol met advantage achttien'),('b','attack roll')]:
            channel = 'sum' if mode in ('equal','adaptive','mixed') else seat
            transcript = (root / f'nl{scene}-ab-{mode}-{channel}.wav.txt').read_text()
            words = set(re.findall(r"[^\W_]+",transcript.casefold()))
            reference = line.split()
            matches = [w for w in reference if w in words]
            missing = [w for w in reference if w not in words]
            print(scene,mode,seat,len(matches),len(reference),','.join(matches) or '-',
                  ','.join(missing) or '-',sep='\t')
