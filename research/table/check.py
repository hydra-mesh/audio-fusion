"""Reproducible two-seat room simulations. Never access a live device."""
import argparse
import copy
from collections import Counter
import io
import json
from pathlib import Path
import re
import subprocess as sp
import tempfile
import warnings

import numpy as np
from scipy import signal
from scipy.io import wavfile
import soundfile as sf

parser = argparse.ArgumentParser()
parser.add_argument('corpus', type=Path)
parser.add_argument('--sweep', action='store_true')
parser.add_argument('--controls',action='store_true')
parser.add_argument('--decode', nargs=2, metavar=('CLI', 'MODEL'))
here = Path(__file__).parent
rate = 16000
n = 6 * rate
pairs = [
    ('777-126732-0000', '2277-149874-0004'),
    ('2086-149220-0020', '2035-147961-0003'),
    ('the goblin opens a heavy wooden door', 'cast shield before rolling dice'),
    ('three dragons guard the ancient tower', 'please check my silver dagger'),
    ('1272-135031-0006','1919-142785-0000'),
]
sounds = [
    ['1-137-A-32','1-101336-A-30','1-118206-A-31','1-118559-A-17'],
    ['2-104168-A-32','2-114254-A-30','2-119139-A-31','2-102581-A-29','2-109759-A-26']
]


def rms(x):
    return np.sqrt(np.mean(x*x))


def speech(text, seat):
    """Read a LibriSpeech utterance or synthesize one D&D line."""
    if '-' in text:
        reader, chapter, _ = text.split('-')
        folder = args.corpus/'LibriSpeech/dev-clean'/reader/chapter
        data, sr = sf.read(folder/(text+'.flac'))
        assert sr == rate
        words = next(line.split()[1:] for line in (folder/(reader+'-'+chapter+'.trans.txt')).read_text().splitlines()
                     if line.startswith(text+' '))
    else:
        raw = sp.check_output(['espeak-ng','-D','-v',['en-us','en+f3'][seat],'-s','145','--stdout',text])
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            sr, x = wavfile.read(io.BytesIO(raw))
        data = signal.resample_poly(x.astype(float),rate,sr)
        words = text.split()
    data = data * [.065,.034][seat]/rms(data)
    return np.pad(data,(rate,n-rate-len(data))),[w.lower() for w in words]


def ambience(group, rng):
    """Combine ESC-50 field recordings with a fan and simulated bouncing dice."""
    bed = rng.normal(0,.002,n)+.013*np.sin(np.arange(n)*2*np.pi*90/rate)
    for i, clip in enumerate(sounds[group]):
        data, sr = sf.read(args.corpus/(clip+'.wav'))
        x = signal.resample_poly(data,rate,sr)
        bed += np.roll(np.pad(x,(0,n-len(x))),i*13207)*.004/rms(x)
    for j in range(10):
        start = int(rate*(1.55+.035*j+.006*j*j))
        bed[start:start+480] += rng.normal(0,.07,480)*np.exp(-np.arange(480)/55)
    return bed


def microphone(x, mobile):
    """Illustrative band limits and presence lift at the mixer rate."""
    low, high, lift = (180,5500,.5) if mobile else (95,7200,.22)
    band = signal.butter(2,[low,high],fs=rate,btype='bandpass',output='sos')
    presence = signal.butter(2,[1800,3900],fs=rate,btype='bandpass',output='sos')
    return signal.sosfilt(band,x+lift*signal.sosfilt(presence,x))


def room(a,b,noise,flip,rng):
    """Use different arrival paths and nearby device responses at each seat."""
    tracks = []
    for i,(near,far) in enumerate([(a,b),(b,a)]):
        dry = near + .27*np.roll(far,[39,57][i])
        echo = .16*np.roll(dry,320)+.09*np.roll(dry,781)
        mic = microphone(dry+echo+np.roll(noise,17*i),i!=flip)
        tracks.append(np.clip(mic+rng.normal(0,.002,n),-1,1))
    return tracks


def score(x,ref):
    """Scale-invariant signal-to-distortion ratio in dB relative to dry speech."""
    target = np.dot(x,ref)/np.dot(ref,ref)*ref
    return 20*np.log10((rms(target)+1e-10)/(rms(x-target)+1e-10))


def active(x):
    return np.sqrt(np.mean(x.reshape(-1,320)**2,axis=1))>.006


def summarize(rows):
    """Report mean signal scores and pooled detector counts for each path."""
    print('set path solo_dB overlap_A_dB overlap_B_dB noise_delta_dB speech_recall overlap_recall false_split noise_speech')
    for group in sorted(set(k[0] for k in rows)):
        for path in sorted(set(k[1] for k in rows if k[0]==group)):
            r=np.array(rows[group,path])
            totals=r.sum(axis=0)
            metrics=[np.nanmean(r[:,i]) for i in range(4)]
            metrics.extend(100*totals[i]/max(1,totals[i+1]) for i in (4,6,8,10))
            print(group,path,*[round(float(v),2) if path!='raw' or i<4 else '-' for i,v in enumerate(metrics)])


def run(tmp):
    """Generate solo and simultaneous takes and apply a fixed scoring layout."""
    rows={}
    decode=[]
    for j,pair in enumerate(pairs):
        if args.sweep and j not in (0,2): continue
        (a,wa),(b,wb)=[speech(t,i) for i,t in enumerate(pair)]
        assert set(wa).isdisjoint(wb)
        group='extra' if j==4 else ['tune','check'][j%2]
        for flip in range(2):
            for solo in [True,False]:
                rng=np.random.default_rng(411+j)
                noise=ambience(j%2,rng)
                y=b*int(not solo)
                def microphones(x,z):
                    return room(x,z,noise,flip,copy.deepcopy(rng))
                inputs=microphones(a,y)
                if args.controls and not solo and flip==0 and j in (1,3,4):
                    for case,tracks in [('both',inputs),('A',microphones(a,0*b)),
                                        ('B',microphones(0*a,b))]:
                        for label,track in zip(['left','right'],tracks):
                            wav=tmp/f'{j}-{case}-{label}.wav'
                            wavfile.write(wav,rate,np.round(track*32767).astype('<i2'))
                            decode.append((wav,wa if case!='B' else [],wb if case!='A' else []))
                for name,x in zip('ab',inputs):
                    x.astype('<f4').tofile(tmp/(name+'.raw'))
                sp.run(['node',here/'render.mjs',tmp]+(['sweep'] if args.sweep else []),check=True)
                def read(path,index=0):
                    return np.fromfile(tmp/(path+str(index)+'.raw'),dtype='<f4').astype(float)
                raw=read('raw')
                talk=active(a)|active(y)
                both=active(a)&active(y)
                for p in tmp.glob('*.json'):
                    path=p.stem
                    if path=='raw':
                        voice=overlap=np.zeros(len(talk),dtype=bool)
                    else:
                        voice,overlap=np.array(json.loads(p.read_text()),dtype=bool).T
                    x=read(path)
                    z=read(path,1) if path.startswith('s') else x
                    assert np.all(np.isfinite(x)) and np.all(np.isfinite(z))
                    rows.setdefault((group,path),[]).append([
                        score(x,a) if solo else np.nan,score(x,a) if not solo else np.nan,
                        score(z,y) if not solo else np.nan,
                        20*np.log10(rms(x[:rate-640])/rms(raw[:rate-640])),
                        sum(voice&talk),sum(talk),sum(overlap&both),sum(both),
                        sum(overlap) if solo else 0,len(overlap) if solo else 0,sum(voice[:48]),48])
                    if args.decode and not solo and flip==0 and j in (1,3,4):
                        for label,track in [('main',x)]+([('second',z)] if path=='split' else []):
                            wav=tmp/f'{j}-{path}-{label}.wav'
                            wavfile.write(wav,rate,np.round(track*32767).astype('<i2'))
                            decode.append((wav,wa,wb))
    summarize(rows)
    if args.decode:
        cli,model=args.decode
        sp.run([cli,'-m',model,'-l','en','-t','2','-ng','-nt','-otxt','-nf','-bs','1','-bo','1','-tp','0',
                *[r[0] for r in decode]],check=True,stdout=sp.DEVNULL)
        for wav,wa,wb in sorted(decode):
            text=Path(str(wav)+'.txt').read_text().lower()
            words=Counter(re.findall('[a-z0-9]+',text))
            print(wav.stem,*[' '.join((Counter(ref)&words).elements()) or '-' for ref in (wa,wb)],text.strip(),sep=' | ')


if __name__ == '__main__':
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        run(Path(work))
