"""Two independent complete-utterance controls for overlap and quiet-only speech."""
import argparse
from collections import Counter
import hashlib
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
import soundfile as sf

from check import rate, n, room

examples = [('1462-170138-0012','1673-143397-0009'), ('174-168635-0009','1988-147956-0010')]


def utterance(root, name, start, level):
    """Preserve the complete utterance and load its reference transcript."""
    speaker, chapter, _ = name.split('-')
    folder = root/speaker/chapter
    x, sr = sf.read(folder/(name+'.flac'))
    assert sr == rate
    out = np.zeros(n)
    out[start:start+len(x)] = x*level/np.sqrt(np.mean(x*x))
    lines = (folder/f'{speaker}-{chapter}.trans.txt').read_text().splitlines()
    words = next(line.lower().split()[1:] for line in lines if line.startswith(name+' '))
    return out, words


def run(args, folder):
    """Deduplicate byte-identical waveforms across builds before CPU decoding."""
    files, rows = {}, []
    for j,(left,right) in enumerate(examples):
        a,wa = utterance(args.root,left,8000,.055)
        b,wb = utterance(args.root,right,8000+[10720,16960][j],.026)
        assert set(wa).isdisjoint(wb)
        print(j,'A',' '.join(wa),'B',' '.join(wb))
        for solo in (False,True):
            label = str(j)+('-soloB' if solo else '-both')
            inputs = list(room(a*int(not solo),b,621+j,hard=bool(j)))[:2]
            for id,pcm in zip('ab',inputs):
                pcm.tofile(folder/id)
            subprocess.run(['node',Path(__file__).with_name('replay.mjs'),folder,'2',
                            *args.dist],check=True)
            tracks = {'mic':inputs}
            for file in sorted(folder.glob('*.json')):
                tracks[file.stem] = [np.fromfile(folder/(file.stem+id),'<f4') for id in 'ab']
            for name, pair in tracks.items():
                for id,pcm,ref in zip('AB',pair,(wa,wb)):
                    if solo and id=='A':
                        continue
                    data = np.rint(pcm*32767).astype('<i2')
                    digest = hashlib.sha256(data.tobytes()).hexdigest()
                    if digest not in files:
                        files[digest] = folder/(digest+'.wav')
                        sf.write(files[digest],data,rate,subtype='PCM_16')
                    rows.append((label,name,id,ref,files[digest]))

    cli,model = args.decode
    subprocess.run([cli,'-m',model,'-l','en','-t','2','-ng','-nt','-otxt','-nf',
                    '-bs','1','-bo','1','-tp','0',*files.values()],check=True,stdout=subprocess.DEVNULL)
    for label,name,id,ref,path in rows:
        text = Path(str(path)+'.txt').read_text().lower().strip()
        hits = list((Counter(ref)&Counter(re.findall('[a-z0-9]+',text))).elements())
        print(label,name,id,f'{len(hits)}/{len(ref)}',' '.join(hits) or '-',text,sep=' | ')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('dist',nargs='+',type=Path)
    parser.add_argument('--decode',nargs=2,required=True)
    with TemporaryDirectory() as tmp:
        run(parser.parse_args(),Path(tmp))
