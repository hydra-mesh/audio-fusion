"""Near-microphone controls at the same fixed positions used by the separator scorer."""
import argparse
from collections import Counter
import re
from pathlib import Path
import subprocess as sp
from tempfile import TemporaryDirectory
import numpy as np
import soundfile as sf
from research.party.scene import table, seats, room, span, rate


def run(args,root):
    table.args=args
    jobs=[]
    for count,mics,real in [(4,2,False),(8,6,True)]:
        sources,refs=seats(count,real)
        inputs=room(sources,mics,None)
        for i,ref in enumerate(refs):
            mic=int(np.floor(i*mics/count+.5))%mics
            for label,turn in [('both',0),('solo',1+i%2)]:
                start=(turn*(count//2)+i//2)*span
                x=inputs[mic][start:start+span].astype('<f4')
                path=root/f'{count}-{i}-{label}.wav'
                sf.write(path,np.rint(x*32767).astype('<i2'),rate,subtype='PCM_16')
                jobs.append((path,ref,mic))
    cli,model=args.decode
    sp.run([cli,'-m',model,'-l','en','-t','1','-ng','-nt','-otxt','-nf','-bs','1','-bo','1',
            '-tp','0',*[p for p,_,_ in jobs]],check=True,stdout=sp.DEVNULL)
    for path,ref,mic in jobs:
        text=Path(str(path)+'.txt').read_text().lower().strip()
        hits=list((Counter(ref)&Counter(re.findall('[a-z0-9]+',text))).elements())
        print(path.stem,mic,f'{len(hits)}/{len(ref)}',' '.join(hits) or '-',text,sep=' | ')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('corpus',type=Path)
    parser.add_argument('--decode',nargs=2,required=True)
    with TemporaryDirectory() as work:
        run(parser.parse_args(),Path(work))
