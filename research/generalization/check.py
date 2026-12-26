"""Compare microphone-focused outputs on unseen LibriSpeech speakers."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
import soundfile as sf

pairs = [('1462-170138-0000','1673-143396-0000'), ('174-168635-0002','1988-147956-0000'),
         ('1993-147149-0000','2078-142845-0004'), ('2412-153947-0002','2428-83699-0000')]
rate = 16000
n = 8*rate


def dry(root, name, start, level):
    """Place five seconds of speech on the common sample grid."""
    speaker, chapter, _ = name.split('-')
    x, sr = sf.read(root/speaker/chapter/(name+'.flac'), frames=5*rate)
    assert sr == rate and len(x) == 5*rate
    out = np.zeros(n)
    out[start:start+len(x)] = x*level/np.sqrt(np.mean(x*x))
    return out


def delay(x, samples):
    """Shift with a silent prefix and no wraparound."""
    return np.pad(x, (samples,0))[:n]


def room(a, b, seed, hard):
    """Synthesize two nearby microphones and a third between the speakers."""
    rng = np.random.default_rng(seed)
    echo, noise, bleed = (.31,.005,.42) if hard else (.10,.001,.20)
    signals = [a+bleed*delay(b,49), b+bleed*delay(a,58),
               .52*delay(a,24)+.46*delay(b,29)]
    for i,x in enumerate(signals):
        wet = x+echo*delay(x,225+17*i)-.6*echo*delay(x,613-21*i)
        yield np.clip(wet+rng.normal(0,noise,n),-1,1).astype('<f4')


def score(x, y, mask):
    """Zero-mean SI-SDR over the same active overlap samples for every method."""
    assert x.shape == y.shape and np.isfinite(x).all()
    x,y = x[mask],y[mask]
    x,y = x-x.mean(),y-y.mean()
    assert np.sum(x*x)>0 and np.sum(y*y)>0
    target = y*np.sum(x*y)/np.sum(y*y)
    return 10*np.log10(max(1e-14,np.sum(target**2))/max(1e-12,np.sum((x-target)**2)))


def run(args, folder):
    """Pool detector frame counts and average pair scores for each condition."""
    digest = hashlib.sha256()
    rows = {}
    for j,(left,right) in enumerate(pairs):
        a = dry(args.root,left,8000,.055)
        b = dry(args.root,right,8000+[10720,16960,22560,14720][j],.026)
        active = [np.mean(x.reshape(-1,320)**2,axis=1)>.006**2 for x in (a,b)]
        both = active[0] & active[1]
        solo = active[0] ^ active[1]
        mask = both.repeat(320)
        for hard in (False,True):
            tracks = list(room(a,b,621+j,hard))
            condition = 'echo' if hard else 'mild'
            rows.setdefault((condition,2,'near-mics'),[]).append(
                [score(x,y,mask) for x,y in zip(tracks,(a,b))])
            for i,pcm in enumerate(tracks):
                digest.update(pcm.tobytes())
                pcm.tofile(folder/'abc'[i])
            for count in (2,3):
                subprocess.run(['node',Path(__file__).with_name('replay.mjs'),folder,str(count),
                                *args.dist],check=True)
                for file in sorted(folder.glob('*.json')):
                    stem = file.stem
                    tracks = [np.fromfile(folder/(stem+id),'<f4').astype(float) for id in 'ab']
                    values = [score(x,y,mask) for x,y in zip(tracks,(a,b))]
                    flags = json.loads(file.read_text())
                    if flags:
                        overlap = np.array([f[0] for f in flags])
                        pair = np.array([f[2]=='ab' for f in flags])
                        values.extend([(overlap & both).sum(),both.sum(),(overlap & solo).sum(),
                                       solo.sum(),(pair & both).sum(),sum(f[1] for f in flags[:25]),25])
                    key = (condition,count,stem)
                    rows.setdefault(key,[]).append(values)
    print('input_sha256',digest.hexdigest())
    print('room mics path overlapA_dB overlapB_dB overlapTP/both FP/solo AB/both speech/noise')
    for key,values in sorted(rows.items()):
        scores = np.array(values)
        means = scores[:,:2].mean(axis=0)
        counts = scores[:,2:].sum(axis=0).astype(int)
        print(*key,*(f'{x:.2f}' for x in means),*(f'{counts[i]}/{counts[k]}' for i,k in
              [(0,1),(2,3),(4,1),(5,6)] if counts.size))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('dist',nargs='+',type=Path)
    with TemporaryDirectory() as tmp:
        run(parser.parse_args(),Path(tmp))
