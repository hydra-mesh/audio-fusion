"""Paired speech tests. Never use clean sources to estimate filters or choose channels."""
import argparse
from collections import Counter
import re
from pathlib import Path
import tempfile
import subprocess as sp
from types import SimpleNamespace
import numpy as np
from scipy import signal
from scipy.io import wavfile
from research.table import check as table


def beamform(tracks, causal):
    """Two masked spatial covariances and a diagonally loaded Souden filter per bin."""
    _, _, x = signal.stft(tracks, fs=16000, nperseg=640, noverlap=320, nfft=1024)
    x = x.transpose(1,2,0)
    power = abs(x)**2
    mask = power**2/(np.sum(power**2,axis=-1,keepdims=True)+1e-18)
    outer = x[...,None]*x[...,None,:].conj()
    def covariance(i):
        p = outer * mask[...,i,None,None]
        if causal:
            return signal.lfilter([.06],[1,-.94],p,axis=1)
        return p.mean(axis=1,keepdims=True)
    cov = [covariance(i) for i in range(2)]
    out = []
    for i in range(2):
        noise = cov[1-i]
        load = .01*noise.trace(axis1=-1,axis2=-2).real+1e-11
        matrix = np.linalg.solve(noise+load[...,None,None]*np.eye(2),cov[i])
        weight = matrix[...,i]/(matrix.trace(axis1=-1,axis2=-2)[...,None]+1e-12)
        y = (weight.conj()*x).sum(axis=-1)
        _, pcm = signal.istft(y,fs=16000,nperseg=640,noverlap=320,nfft=1024)
        out.append(pcm[:table.n])
    return np.array(out)


def render(folder, method, tracks):
    """Render the raw microphones through either the public API or a research comparator."""
    if method in ['mvdr','recursive']:
        return beamform(tracks,method=='recursive')
    for key,track in zip('ab',tracks):
        track.astype('<f4').tofile(folder/f'{key}.raw')
    name,build=method.split('=',1)
    sp.run(['node',Path(__file__).with_name('render.mjs'),folder,build]+([name] if name in ['pre','post'] else []),check=True)
    return np.stack([np.fromfile(folder/f'out{i}.raw',dtype='<f4') for i in range(2)])


def run(folder,args):
    """Keep the original three reference pairs, normalization and decoding settings."""
    table.args=SimpleNamespace(corpus=args.corpus)
    jobs=[]
    totals={}
    for j in args.pairs:
        (a,wa),(b,wb)=[table.speech(t,i) for i,t in enumerate(table.pairs[j])]
        rng=np.random.default_rng(411+j)
        noise=table.ambience(j%2,rng)
        tracks=np.array(table.room(a,b,noise,0,rng),dtype='<f4')
        for method in args.methods:
            name=method.split('=')[0]
            out=render(folder,method,tracks)
            assert out.shape==tracks.shape and np.isfinite(out).all()
            for i,(ref,stem,track) in enumerate(zip([wa,wb],[a,b],out)):
                path=folder/f'{j}-{name}-{"AB"[i]}.wav'
                track=np.clip(track,-1,1)
                wavfile.write(path,table.rate,np.rint(track*32767).astype('<i2'))
                jobs.append((name,path,i,ref,table.score(track,stem)))
    if args.decode:
        cli,model=args.decode
        sp.run([cli,'-m',model,'-l','en','-t','2','-ng','-nt','-otxt','-nf','-bs','1','-bo','1','-tp','0',
                *[r[1] for r in jobs]],check=True,stdout=sp.DEVNULL)
    for name,path,i,ref,sdr in jobs:
        text=Path(str(path)+'.txt').read_text().lower().strip() if args.decode else ''
        words=re.findall('[a-z0-9]+',text)
        hits=list((Counter(ref)&Counter(words)).elements())
        score=totals.setdefault(name,np.zeros((2,4)))
        score[i]+=[len(hits),len(ref),sdr,len(words)-len(hits)]
        print(path.stem,round(sdr,2),' '.join(hits) or '-',text,sep=' | ')
    for name,score in totals.items():
        print(name,*[f'{int(h)}/{int(t)} ({s/len(args.pairs):.2f} dB, {int(extra)} unmatched)' for h,t,s,extra in score])


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('corpus',type=Path)
    parser.add_argument('methods',nargs='+')
    parser.add_argument('--pairs',nargs='+',type=int,default=[1,3,4])
    parser.add_argument('--decode',nargs=2)
    with tempfile.TemporaryDirectory() as work:
        run(Path(work),parser.parse_args())
