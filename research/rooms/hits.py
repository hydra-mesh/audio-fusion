"""Count exact seat-specific reference hits in the four-device Dutch replay."""
from collections import Counter
import csv
import json
from pathlib import Path
import re
import sys

root=Path(sys.argv[1])
def tokens(text):
    return re.findall(r'[^\W_]+',text.casefold())

out=csv.writer(sys.stdout,delimiter='\t',lineterminator='\n')
out.writerow('pair seat build exclusive solo both retained retained_positions'.split())
for scene in ['nl0','nl1','nl2']:
    a,b=map(tokens,json.loads((root/(scene+'.json')).read_text()))
    for seat,words,other in [('a',a,b),('b',b,a)]:
        exclusive=Counter(w for w in words if w not in other)
        for build in sys.argv[2:]:
            def heard(take):
                text=(root/f'{scene}-{take}-{build}-{seat}.wav.txt').read_text()
                return exclusive & Counter(tokens(text))
            if build in ('dry', 'norm'):
                out.writerow([scene, seat, build, exclusive.total(), heard(seat).total(), '-', '-', '-'])
                continue
            solo,both=heard(seat),heard('ab')
            retained=solo & both
            pos=[]
            for i,w in enumerate(words,1):
                if retained[w]:
                    pos.append(str(i))
                    retained[w]-=1
            out.writerow([scene,seat,build,exclusive.total(),solo.total(),both.total(),len(pos),','.join(pos) or '-'])
