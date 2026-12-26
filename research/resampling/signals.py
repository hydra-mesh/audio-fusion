import numpy as np
from scipy.signal import resample_poly, butter, sosfilt
from pathlib import Path
import sys
for p in sorted(Path(sys.argv[1]).glob('*.raw')):
    i=int(p.stem[-1])
    rate=44100 if i%2 else 48000
    x=np.fromfile(p,dtype=np.float32)
    y=resample_poly(x,rate,16000)
    y.astype('f').tofile(p.with_suffix('.clean'))
    z=sosfilt(butter(8,[9500,15000],btype='bandpass',fs=rate,output='sos'),np.random.default_rng(i).standard_normal(len(y)))
    (y+z*np.std(y)/np.std(z)).astype('f').tofile(p.with_suffix('.noise'))
