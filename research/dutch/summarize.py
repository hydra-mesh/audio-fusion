"""Recount exact matches, game terms and matched-solo retention from the transcript."""
from collections import Counter
import re
import sys


def words(s):
    return re.findall(r'[^\W_]+',s.casefold())


def tally(file):
    rows, refs, numbers = {}, {}, {}
    for line in file:
        if ' | ' not in line:
            if ' A ' in line:
                j, text = line.split(' A ')
                for seat,ref in zip('AB',text.split(' B ')):
                    refs[int(j),seat] = words(ref)
            continue
        j,case,path,seat,count,hits,hypothesis = line.strip('\n').split(' | ',6)
        ref = refs[int(j),seat]
        kept = Counter(ref) & Counter(words(hypothesis))
        assert count == f'{kept.total()}/{len(ref)}'
        assert hits == (' '.join(kept.elements()) or '-')
        rows[int(j),case,path,seat] = kept
        if j=='3' and seat=='B':
            # Secondary semantic check only. Never change the exact word score.
            values = {'twaalf':'12','zeventien':'17','12':'12','17':'17'}
            numbers[case,path] = [values[t] for t in words(hypothesis) if t in values]
    examples = sorted({j for j,seat in refs})
    assert examples in ([0,1,2,3], [2,3])
    assert len(rows)==14*len(examples)
    for group,ids in [('real',(0,1)),('game',(2,3))]:
        if ids[0] not in examples:
            continue
        for case,paths in [('both',['mic','equal','adaptive','mixed','split']),('solo',['mic','split'])]:
            for path in paths:
                counts=[]
                for seat in 'AB':
                    total=sum(len(refs[j,seat]) for j in ids)
                    hits=sum(rows[j,case,path,seat].total() for j in ids)
                    counts.append(f'{seat} {hits}/{total}')
                print(group,case,path,*counts)
    print('Split overlap relative to solo B')
    for j in examples:
        both = rows[j,'both','split','B']
        solo = rows[j,'solo','split','B']
        retained = solo&both
        only = both-solo
        print(j,f'{retained.total()}/{solo.total()}',' '.join(retained.elements()) or '-',
              'only during overlap',' '.join(only.elements()) or '-',sep=' | ')
    for j,seat,keys in [(2,'A','mira dolk'),(2,'B','wacht cast shield'),
                        (3,'A','arwen vuurbal'),(3,'B','zeventien twaalf schade')]:
        def key_hits(case,path):
            return ' '.join(k for k in keys.split() if rows[j,case,path,seat][k]) or '-'
        print(j,seat,keys,'split solo',key_hits('solo','split'),
              'split both',key_hits('both','split'),'mic solo',key_hits('solo','mic'),sep=' | ')
    print('B dice line, exact numbers including digit forms')
    for (case,path),matches in numbers.items():
        print(case,path,' '.join(matches) or '-')


if __name__ == '__main__':
    tally(sys.stdin)
