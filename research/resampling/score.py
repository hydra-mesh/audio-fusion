import re,sys
from pathlib import Path
import numpy as np
from collections import Counter
root=Path(sys.argv[1])
def tokens(p):
    return re.findall(r'[^\W_]+',p.read_text().casefold())
def distance(a,b):
    row=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        prev,row=row,[i]
        for j,y in enumerate(b,1):
            row.append(min(row[-1]+1,prev[j]+1,prev[j-1]+(x!=y)))
    return row[-1]
print('clip scene build words hits edits relative_error_db')
for p in sorted(root.glob('??[0-9].txt')):
    words=tokens(p)
    ref=np.fromfile(p.with_suffix('.ref'),dtype='f')
    for scene in ['clean','noise']:
        for name in sys.argv[2:]:
            path=root/f'{p.stem}-{scene}-{name}-sum.pcm'
            x=np.fromfile(path,dtype='f')
            db=10*np.log10(np.sum((ref-x)**2)/np.sum(ref**2))
            text=tokens(path.with_suffix('.wav.txt'))
            print(p.stem,scene,name,len(words),(Counter(words)&Counter(text)).total(),distance(words,text),round(float(db),2))
