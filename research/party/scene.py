"""Model a circular table with moving players, shared microphones and fixed seats."""
import argparse
from collections import Counter
import hashlib
import io
from pathlib import Path
import re
import subprocess as sp
from tempfile import TemporaryDirectory
import warnings

import numpy as np
from scipy import signal
from scipy.io import wavfile
import soundfile as sf
from research.party.sweep import replay,activity,rates
from research.table import check as table

readers = ['5338-24615-0010','5536-43359-0000','5694-64025-0004','5895-34615-0001',
           '6241-61943-0001','6295-244435-0019','6313-66125-0002','6319-275224-0007']
lines = [
    'behind the iron gate two wolves attack',
    'i cast shield',
    'roll for damage with advantage',
    'thirteen points of fire',
    'the wizard unlocks a hidden chest',
    'check for traps first',
    'goblins rush down the broken stairs',
    'protect our healer',
]
voices=['en-us','en+f3','en+m3','en-us+f2','en-sc','en+f4','en-us+m2','en+f1']
rate=table.rate
span=6*rate


def dry(i,real):
    if real:
        name=readers[i]
        folder=table.args.corpus/'LibriSpeech/dev-clean'/Path(*name.split('-')[:2])
        x,sr=sf.read(folder/(name+'.flac'))
        assert sr==rate
        rows=next(folder.glob('*.trans.txt')).read_text().lower().splitlines()
        words=next(row.split()[1:] for row in rows if row.startswith(name+' '))
    else:
        audio=sp.check_output(['espeak-ng','-D','-v',voices[i],'-s','148','--stdout',lines[i]])
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            sr,raw=wavfile.read(io.BytesIO(audio))
        x=signal.resample_poly(raw.astype(float),rate,sr)
        words=lines[i].split()
    return x/table.rms(x)*[.069,.029,.054,.021,.055,.028,.088,.024][i],words


def seats(count,real):
    # One simultaneous encounter per pair, then its two isolated controls.
    rounds=count//2
    n=3*rounds*span
    sources=np.zeros((count,n))
    refs=[]
    for i in range(count):
        x,words=dry(i,real)
        refs.append(words)
        if i%2:assert set(words).isdisjoint(refs[i-1])
        offset=int(rate*(.65+.57*(i%2)))
        assert offset+len(x)<span
        for turn in [0,1+i%2]:
            start=(turn*rounds+i//2)*span+offset
            sources[i,start:start+len(x)]=x
    return sources,refs


def room(sources,mics,music):
    count,n=sources.shape
    rng=np.random.default_rng(374+count)
    radius={4:1.,6:1.35,8:1.6}[count]
    # Repeat the same background in each matched control.
    bed=np.tile(np.concatenate([table.ambience(i%2,rng) for i in range(count//2)]),3)
    # A chair scrape approximation with a sweeping resonance.
    t=np.arange(rate//2)/rate
    scrape=.018*np.sin(2*np.pi*(170*t+290*t*t))*np.hanning(len(t))
    for k in range(0,n,span):bed[k+2*rate:k+2*rate+len(t)]+=scrape
    if music:
        x,sr=sf.read(music,always_2d=True)
        x=signal.resample_poly(x.mean(axis=1),rate,sr)
        bed+=np.resize(x,n)*.009/table.rms(x)
    inputs=[]
    grid=np.arange(n)
    anchors=np.arange(0,n+1,320)
    for j in range(mics):
        mic=np.roll(bed,10*j).copy()
        for i,source in enumerate(sources):
            # Piecewise-linear distance, with continuously interpolated arrival time.
            angle=2*np.pi*(i/count-j/mics)
            r=radius+.43+.19*np.sin(2*np.pi*(anchors/span+i/count))
            distance=np.sqrt(.22**2+r*r+radius**2-2*r*radius*np.cos(angle))
            d=np.interp(grid,anchors,distance)
            direct=np.interp(grid-d*(rate/343),grid,source,left=0)*(.48/d)
            mic+=direct
            for lag,gain in [(293+j*19,.12),(691+i*7,-.08),(1101-j*9,.045)]:
                mic[lag:]+=direct[:-lag]*gain*(count/4)
        hiss=np.tile(rng.normal(0,.0018,n//3),3)
        inputs.append(np.clip(table.microphone(mic,j%2)+hiss,-1,1))
    return inputs


def run(args,root):
    table.args=args
    choice=Path(__file__).with_name('sweep.txt').read_text().splitlines()[1].split()[0]
    strength,dominance=map(int,choice[1:].split('d'))
    paths={'equal':{'mode':'equal'},'adaptive':{'mode':'adaptive'},'mixed':{'output':'mixed'},
           'split':{'output':'separated'},'tuned':{'output':'separated','suppression':strength/10,'dominance':dominance}}
    jobs={}
    rows=[]
    print('candidate',choice)
    print('scene path speech overlap false_split noise_speech noise_RMS p95_ms')
    for count,mics,real,music in [(4,2,False,None),(6,4,False,None),(8,6,True,None),
                                  (8,6,False,None)]+([(8,6,False,args.music)] if args.music else []):
        name=f'{count}x{mics}'+('readers' if real else 'game')+('Music' if music else '')
        sources,refs=seats(count,real)
        inputs=room(sources,mics,music)
        active=activity(sources)
        # Frames well before the first word of each six second round.
        quiet=np.arange(len(active))%300<25
        for path,tracks,flags,p95 in replay(root,inputs,paths):
            scores=[*rates(active,flags),np.mean(flags[quiet]&1)] if path not in ['equal','adaptive'] else []
            print(name,path,*([round(v,4) for v in scores] or ['-']*4),
                  round(table.rms(tracks[0].reshape(-1,320)[quiet]),5),round(p95,3),flush=True)
            if not args.decode or not (real or count==4):continue
            for i,ref in enumerate(refs):
                near=int(np.floor(i*mics/count+.5))%mics
                track=tracks[near] if len(tracks)>1 else tracks[0]
                for label,turn in [('both',0),('solo',1+i%2)]:
                    if label=='solo' and path not in ['split','tuned']:continue
                    start=(turn*(count//2)+i//2)*span
                    pcm=np.rint(track[start:start+span]*32767).astype('<i2')
                    key=hashlib.sha256(pcm).hexdigest()
                    if key not in jobs:
                        jobs[key]=root/(key+'.wav')
                        sf.write(jobs[key],pcm,rate,subtype='PCM_16')
                    rows.append((name,path,i,label,near,ref,jobs[key]))
    if not args.decode:return
    cli,model=args.decode
    sp.run([cli,'-m',model,'-l','en','-t','1','-ng','-nt','-otxt','-nf','-bs','1','-bo','1',
            '-tp','0',*jobs.values()],check=True,stdout=sp.DEVNULL)
    print('scene | path | seat | condition | mic | score | reference | hits | transcript')
    for name,path,i,label,near,ref,file in rows:
        words=Path(str(file)+'.txt').read_text().lower().strip()
        hits=list((Counter(ref)&Counter(re.findall('[a-z0-9]+',words))).elements())
        print(name,path,i,label,near,f'{len(hits)}/{len(ref)}',' '.join(ref),' '.join(hits) or '-',words,sep=' | ')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('corpus',type=Path)
    parser.add_argument('--music',type=Path)
    parser.add_argument('--decode',nargs=2)
    with TemporaryDirectory() as work:
        run(parser.parse_args(),Path(work))
