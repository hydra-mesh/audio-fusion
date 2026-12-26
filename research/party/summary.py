"""Aggregate exact hits by alternating loud and quiet seats, retaining the control denominator."""
from pathlib import Path
from collections import defaultdict

def summarize():
    rows=defaultdict(lambda:[0,0,0,0])
    for line in Path(__file__).with_name('results.txt').read_text().splitlines():
        if ' | ' not in line or line.startswith('scene'):continue
        scene,path,seat,condition,mic,score,*_=line.split(' | ')
        i=2*(int(seat)%2)
        hit,total=map(int,score.split('/'))
        row=rows[scene,path,condition]
        row[i]+=hit
        row[i+1]+=total
    for (scene,path,condition),(a,na,b,nb) in rows.items():
        print(scene,path,condition,f'{a}/{na}',f'{b}/{nb}')

if __name__=='__main__':summarize()
