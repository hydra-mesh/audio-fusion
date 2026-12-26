"""Summarize check.py output by room, preserving both seat identities."""
from collections import Counter, defaultdict
import sys


def summarize(lines):
    rows = defaultdict(lambda: defaultdict(dict))
    for line in lines:
        if ' | ' not in line:
            continue
        take, method, seat, score, clips, fraction, hits, text = line.rstrip().split(' | ',7)
        matches,total = map(int,fraction.split('/'))
        tokens = Counter(hits.split() if hits!='-' else [])
        assert matches==tokens.total()
        rows[take[:-1],method][seat][take] = (tokens,total,float(score) if score!='-' else 0,int(clips))
    print('room method A B soloB B/soloB retained/soloB overlapA_dB overlapB_dB clipped')
    for key,group in rows.items():
        a,b,solo = (group[s] for s in ('A','B','soloB'))
        assert len(a)==2 and a.keys()==b.keys()==solo.keys()
        def counts(seat):
            return sum(r[0].total() for r in seat.values()),sum(r[1] for r in seat.values())
        baseline = counts(solo)[0]
        same = sum((b[t][0]&solo[t][0]).total() for t in b)
        ratio = f'{100*counts(b)[0]/baseline:.1f}%' if baseline else '-'
        retained = f'{same}/{baseline}' if baseline else '-'
        print(*key,*['{}/{}'.format(*counts(s)) for s in (a,b,solo)],ratio,retained,
              *[f'{sum(r[2] for r in s.values())/2:.2f}' for s in (a,b)],
              sum(r[3] for s in (a,b,solo) for r in s.values()))


if __name__ == '__main__':
    summarize(sys.stdin)
