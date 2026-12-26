"""Frame-level checks with the same recordings as check.py, no decoder."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from research.dutch.check import pairs, place, render


def run(folder,args):
    print('pair case speech_TP/active overlap_TP/both overlap_FP/single speech_FP/inactive')
    for j,pair in enumerate(pairs(args.corpus)):
        dry = [np.mean(place(audio,i).reshape(-1,320)**2,axis=1)>.006**2
               for i,(audio,_) in enumerate(pair)]
        for solo in ('','A','B'):
            _,flags = render(folder,args,pair,j,solo,report=False)
            speech,overlap = flags.T
            left,right = dry[0] & (solo!='B'), dry[1] & (solo!='A')
            active = left|right
            tests = [(speech,active),(overlap,left&right),(overlap,left^right),(speech,~active)]
            print(j,solo or 'both',*(f'{(flag&mask).sum()}/{mask.sum()}' if mask.any() else '-'
                          for flag,mask in tests))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('corpus',type=Path)
    parser.add_argument('dist',type=Path)
    with TemporaryDirectory() as work:
        run(Path(work), parser.parse_args())
