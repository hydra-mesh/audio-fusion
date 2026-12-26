"""Frozen two-seat development set. Only the winning setting goes to the party test."""
from pathlib import Path
import argparse
import json
import subprocess as sp
from tempfile import TemporaryDirectory
import numpy as np
from research.generalization import check as gen


def replay(root, inputs, paths):
    for i, x in enumerate(inputs):
        x.astype('<f4').tofile(root/f'{i}.raw')
    (root/'plan.json').write_text(json.dumps(dict(count=len(inputs),paths=paths)))
    timings=sp.check_output(['node',Path(__file__).with_name('replay.mjs'),root],text=True)
    for line in timings.splitlines():
        name,p95=line.split()
        count=len(inputs) if paths[name].get('output')=='separated' else 1
        tracks=[np.fromfile(root/f'{name}-{i}.pcm','<f4').astype(float) for i in range(count)]
        flags=np.fromfile(root/f'{name}.flags','u1')
        yield name,tracks,flags,float(p95)


def activity(sources):
    return sum(np.mean(x.reshape(-1,320)**2,axis=1)>.006**2 for x in sources)


def rates(active,flags):
    talk=active>0
    both=active>=2
    solo=active==1
    return [np.mean((flags[talk]&1)>0),np.mean(flags[both]>=2),np.mean(flags[solo]>=2)]


def sweep(corpus,root):
    paths={f's{i}d{j}':dict(output='separated',suppression=i/10,dominance=j)
           for i in range(11) for j in range(1,11)}
    rows={name:[] for name in paths}
    for j in range(2):
        a,b=[gen.dry(corpus/'LibriSpeech/dev-clean',key,offset,gain)
             for key,offset,gain in zip(gen.pairs[j],[8000,24000],[.055,.026])]
        inputs=list(gen.room(a,b,918+j,j==1))[:2]
        active=activity([a,b])
        mask=(active==2).repeat(320)
        for name,tracks,flags,p95 in replay(root,inputs,paths):
            sa,sb=[gen.score(x,y,mask) for x,y in zip(tracks,[a,b])]
            speech,overlap,false=rates(active,flags)
            noise=20*np.log10(np.std(tracks[0][:7360])/np.std(np.mean(inputs,axis=0)[:7360]))
            # Equal room weights. A point of false splits costs as much as a missed overlap.
            objective=.4*sa+.6*sb+5*(speech+overlap-false)-.05*noise
            rows[name].append([objective,sa,sb,noise,speech,overlap,false,p95])
    print('setting objective A_dB B_dB noise_dB speech overlap false_split mean_p95_ms')
    for name in sorted(paths,key=lambda n:-np.mean(rows[n],axis=0)[0]):
        print(name,*[f'{x:.5f}' for x in np.mean(rows[name],axis=0)])


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('corpus',type=Path)
    with TemporaryDirectory() as work:
        sweep(parser.parse_args().corpus,Path(work))
