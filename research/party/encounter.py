"""A continuous eight-player scene. Include more voices than the separator can output."""
from pathlib import Path
import argparse
from tempfile import TemporaryDirectory
import numpy as np
from research.party.scene import table, dry, room, activity, replay, rate


def run(root,args):
    table.args=args
    sources=np.zeros((8,72*rate))
    # DM narrates repeatedly. Players interrupt from different seats and sometimes pile in.
    timeline=[
        (0,.8),(1,1.35),(3,2.1),(5,5.2),(2,8),(4,9.3),(0,12),(7,13.4),
        (6,15),(1,18),(0,19),(4,23.1),(5,24),(2,25),(3,27),(7,30),
        (0,32),(1,32.1),(3,32.2),(6,32.3),(4,37),(5,40.5),(7,42.4),
        (0,44),(3,45),(2,47),(6,49.8),(1,50.2),(7,51.3),(0,54.1),
        (2,56),(5,57),(6,60),(4,61),(7,64),(1,65),(0,67.1)]
    for i,start in timeline:
        x,_=dry(i,False)
        begin=int(rate*start)
        # Model a very quiet aside and a raised voice, without changing words.
        factor=.34 if i==1 and start>40 else 1.65 if i==6 else 1
        sources[i,begin:begin+len(x)]+=factor*x
    count=activity(sources)
    print('active_frames',np.bincount(count))
    print('mics speech_TP active false_split solo split_2 total_2 split_3plus total_3plus p95_ms')
    for mics in (2,3,4,5,6):
        inputs=room(sources,mics,None)
        for _,_,flags,p95 in replay(root,inputs,{'game':{'output':'separated'}}):
            pairs=[(count>0,(flags&1)>0)]+[(mask,flags>=2) for mask in [count==1,count==2,count>=3]]
            print(mics,*[x for mask,condition in pairs for x in ((mask&condition).sum(),mask.sum())],
                  round(p95,3),flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('corpus',type=Path)
    with TemporaryDirectory() as work:
        run(Path(work),parser.parse_args())
