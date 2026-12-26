"""Dutch-language acoustic overlap and paired solo controls."""
import argparse
from collections import Counter
import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess
import tarfile
from tempfile import TemporaryDirectory

import numpy as np
import pyarrow.parquet as pq
from scipy.signal import resample_poly
import soundfile as sf

from research.generalization.check import n, rate, room

DIALOGUE = [
    ('Mira pakt haar zilveren dolk en opent de poort.', 'Wacht, ik cast Shield!'),
    ('De draak valt Arwen aan met een vuurbal.', 'Ik rol zeventien, twaalf schade.'),
]


def read(blob):
    audio, sr = sf.read(BytesIO(blob))
    assert audio.ndim == 1
    return audio if sr == rate else resample_poly(audio,rate,sr)


def pairs(root):
    """Fixed IDs and complete takes, chosen before decoding."""
    first = next(pq.ParquetFile(root/'vl.parquet').iter_batches(batch_size=8,use_threads=False))
    vl = {x['ID']:(read(x['Audio']['bytes']), x['Description']) for x in first.to_pylist()}
    rows = (line.split('\t') for line in (root/'dev.tsv').read_text().splitlines())
    refs = {row[1]:row[3] for row in rows}
    with tarfile.open(root/'dev.tar.gz') as archive:
        def nl(name):
            return read(archive.extractfile('dev/'+name).read()), refs[name]
        yield nl('15041258906084442615.wav'),vl['vl07332']
        yield vl['vl11949'],nl('1524587398952942342.wav')
    for lines in DIALOGUE:
        yield [(read(subprocess.check_output(['espeak-ng','-D','-v',voice,'-s','145','--stdout',line])),line)
               for voice,line in zip(('nl','nl+f3'),lines)]


def tokens(text):
    return re.findall(r'[^\W_]+',text.casefold())


def place(audio,seat):
    start = [9600,17280][seat]
    assert start + len(audio) + 700 <= n
    out = np.zeros(n)
    out[start:start+len(audio)] = audio * [.055,.026][seat] / np.sqrt(np.mean(audio**2))
    return out


def render(folder, args, pair, j, solo, report=True):
    a,b = [place(audio,i) for i,(audio,_) in enumerate(pair)]
    inputs = list(room(a if solo!='B' else a*0, b if solo!='A' else b*0, 804+j, bool(j%2)))[:2]
    for id,pcm in zip('ab',inputs):
        pcm.tofile(folder/id)
    subprocess.run(['node',Path(__file__).with_name('replay.mjs'),folder,args.dist],check=True)
    flags = np.asarray(json.loads((folder/'flags.json').read_text()))
    assert flags.shape == (n//320,2)
    if report and not solo:
        active = [np.mean(p.reshape(-1,320)**2,axis=1)>.006**2 for p in (a,b)]
        both = active[0] & active[1]
        print(j,'both active, flagged',both.sum(),(flags[:,1]&both).sum(),flush=True)
    result = {'mic':inputs}
    for path in ['equal','adaptive','mixed','split']:
        result[path] = [np.fromfile(folder/(path+seat),'<f4') for seat in 'ab']
    return result,flags


def run(folder,args):
    files, rows = {},[]
    if args.piper:
        from research.dutch import neural
        source = enumerate(neural.pairs(args.corpus,DIALOGUE,rate),start=2)
    else:
        source = enumerate(pairs(args.corpus))
    for j,pair in source:
        refs = [tokens(text) for _,text in pair]
        assert set(refs[0]).isdisjoint(refs[1])
        print(j,'A',' '.join(refs[0]),'B',' '.join(refs[1]),flush=True)
        for solo in ('','A','B'):
            tracks,_ = render(folder,args,pair,j,solo)
            for path,outputs in tracks.items():
                if solo and path not in ('mic','split'):
                    continue
                for seat,pcm,ref in zip('AB',outputs,refs):
                    if solo and seat!=solo:
                        continue
                    assert len(pcm)==n and np.all(np.abs(pcm)<=1)
                    data = np.rint(pcm*32767).astype('<i2')
                    digest = hashlib.sha256(data.tobytes()).hexdigest()
                    if digest not in files:
                        files[digest] = folder/(digest+'.wav')
                        sf.write(files[digest],data,rate,subtype='PCM_16')
                    rows.append((j, 'solo' if solo else 'both', path,seat,ref,files[digest]))
    subprocess.run([args.cli,'-m',args.corpus/'base.bin','-l','nl','-t','2','-ng','-nt','-otxt','-nf',
                    '-bs','1','-bo','1','-tp','0',*files.values()],check=True,stdout=subprocess.DEVNULL)
    for j,case,path,seat,ref,file in rows:
        text = ' '.join(Path(str(file)+'.txt').read_text().split())
        hits = list((Counter(ref)&Counter(tokens(text))).elements())
        print(j,case,path,seat,f'{len(hits)}/{len(ref)}',' '.join(hits) or '-',text,sep=' | ')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('corpus',type=Path)
    parser.add_argument('cli',type=Path)
    parser.add_argument('dist',type=Path)
    parser.add_argument('--piper',action='store_true')
    with TemporaryDirectory() as work:
        run(Path(work), parser.parse_args())
