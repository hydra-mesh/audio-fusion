"""Fixed inputs, per-seat overlap fidelity and paired Whisper controls."""
import argparse
from collections import Counter
import hashlib
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
from scipy.io import wavfile

from research.generalization.check import score
from research.methods.filters import compare
from research.spatial.compare import beamform
from research.table import check as table

pairs = {'table1': table.pairs[1], 'table4': table.pairs[4],
         'low1': ('3536-23268-0010','3576-138058-0006'),
         'low2': ('3752-4943-0008','3853-163249-0056')}


def low_gain(a,b,noise,rng):
    """Room change and lower B gain, same gain and noise in each solo control."""
    def delayed(x,k):
        return np.pad(x,(k,0))[:len(x)]
    tracks = []
    for i,(near,far) in enumerate([(a,b),(b,a)]):
        dry = near+.38*delayed(far,[75,93][i])
        wet = dry+.31*delayed(dry,595+i*33)-.18*delayed(dry,945-i*28)
        for k in range(12):
            wet += rng.normal(0,.085)*np.exp(-k/6)*delayed(dry,1050+175*k+i*36)
        mic = table.microphone(wet+delayed(noise,i*23),i==0)
        tracks.append(np.clip([1,.65][i]*mic+rng.normal(0,.002,table.n),-1,1))
    return tracks


def outputs(tracks,folder,build):
    yield 'mic',tracks
    for name,x in zip('ab',tracks):
        x.tofile(folder/name)
    runner = Path(__file__).parents[1]/'generalization/replay.mjs'
    subprocess.run(['node',runner,folder,'2',build],check=True)
    for name in ['equal','adaptive','split']:
        yield name,np.stack([np.fromfile(folder/('0-'+name+seat),'<f4') for seat in 'ab'])
    yield 'recursive',beamform(tracks,True)
    yield from compare(tracks)


def run(args,folder):
    table.args = args
    for label,readers in pairs.items():
        (a,wa),(b,wb) = [table.speech(name,i) for i,name in enumerate(readers)]
        assert set(wa).isdisjoint(wb)
        overlap = (table.active(a)&table.active(b)).repeat(320)
        print(label,'A',' '.join(wa),'B',' '.join(wb),'overlap_samples',overlap.sum())
        files,rows = {},[]
        for solo in [False,True]:
            j = int(label[-1])
            rng = np.random.default_rng((411 if label.startswith('table') else 873)+j)
            noise = table.ambience(j%2,rng)
            first = a*int(not solo)
            pair = (table.room(first,b,noise,0,rng) if label.startswith('table')
                    else low_gain(first,b,noise,rng))
            tracks = np.array(pair,dtype='<f4')
            print('input',label,'soloB' if solo else 'both',hashlib.sha256(tracks.tobytes()).hexdigest())
            for method,out in outputs(tracks,folder,args.dist):
                assert out.shape==tracks.shape and np.isfinite(out).all()
                for seat,y,ref,stem in zip('AB',out,[wa,wb],[a,b]):
                    if solo and seat=='A':
                        continue
                    track = np.clip(y.astype(float),-1,1)
                    sdr = '-' if solo else f'{score(track,stem,overlap):.2f}'
                    data = np.rint(track*32767).astype('<i2')
                    digest = hashlib.sha256(data.tobytes()).hexdigest()
                    if digest not in files:
                        files[digest] = folder/(digest+'.wav')
                        wavfile.write(files[digest],table.rate,data)
                    rows.append((method,'soloB' if solo else seat,sdr,int((abs(y)>1).sum()),ref,files[digest]))
        if args.decode:
            cli,model = args.decode
            subprocess.run([cli,'-m',model,'-l','en','-t','1','-ng','-nt','-otxt','-nf',
                            '-bs','1','-bo','1','-tp','0',*files.values()],check=True,stdout=subprocess.DEVNULL)
        for method,seat,sdr,clips,ref,path in rows:
            text = Path(str(path)+'.txt').read_text().lower().strip() if args.decode else ''
            predicted = re.findall('[a-z0-9]+',text)
            hits = list((Counter(ref)&Counter(predicted)).elements())
            print(label,method,seat,sdr,clips,f'{len(hits)}/{len(ref)}' if args.decode else '-',
                  ' '.join(hits) or '-',text or '-',sep=' | ',flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('corpus',type=Path)
    parser.add_argument('dist',type=Path)
    parser.add_argument('--decode',nargs=2,metavar=('CLI','MODEL'))
    with TemporaryDirectory() as work:
        run(parser.parse_args(),Path(work))
