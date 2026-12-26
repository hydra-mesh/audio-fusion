"""Exploratory two-microphone filters. Rows are ordered by input seat."""
import numpy as np
from scipy import signal

stft = dict(fs=16000, nperseg=640, noverlap=320, nfft=1024)
# Frames 0..38 end before the end of the designated 800 ms setup period.
setup = 39


def outer(x):
    return x[..., :, None] * x[..., None, :].conj()


def trace(a):
    return np.trace(a, axis1=-1, axis2=-2).real


def auxiva(x):
    """Online Laplace AuxIVA, one incremental iterative projection per hop."""
    y = np.empty_like(x)
    w = np.tile(np.eye(2, dtype=complex), (x.shape[1],1,1))
    cov = np.tile(w[None], (2,1,1,1))*1e-4
    for t, frame in enumerate(x):
        separated = (w @ frame[..., None])[..., 0]
        norms = np.sqrt(np.mean(abs(separated)**2, axis=0)+1e-8)
        cov = .96*cov + .04*outer(frame)[None]/norms[:,None,None,None]
        for seat in range(2):
            v = cov[seat]+1e-8*np.eye(2)
            unit = np.broadcast_to(np.eye(2)[:,seat:seat+1],frame.shape+(1,))
            vector = np.linalg.solve(w@v,unit)
            row = vector.conj().swapaxes(-2,-1)
            norm = np.sqrt(np.maximum((row@v@vector).real,1e-15))
            w[:,seat,:] = (row/norm)[:,0,:]
        # Back-project each component onto its starting microphone.
        inverse = np.linalg.inv(w)
        y[t] = np.diagonal(inverse, axis1=-2, axis2=-1)*(w@frame[...,None])[...,0]
    return y


def wpe(x):
    """Two-hop delayed, four-tap multichannel WPE using recursive least squares."""
    delay, taps, decay = 2, 4, .98
    inverse = np.tile(np.eye(2*taps, dtype=complex), (x.shape[1],1,1))*.05
    predictor = np.zeros((*inverse.shape[:-1],2),dtype=complex)
    y = x.copy()
    for t in range(delay+taps-1,len(x)):
        history = x[t-delay-taps+1:t-delay+1].transpose(1,0,2).reshape(len(x[t]),-1)
        estimate = (history[:,None,:]@predictor.conj())[:,0]
        y[t] = x[t]-estimate
        variance = np.maximum(np.mean(abs(y[t])**2,axis=-1),1e-8)
        direction = (inverse@history[...,None])[...,0]
        denominator = decay*variance+np.sum(history.conj()*direction,axis=-1).real
        gain = direction/denominator[:,None]
        predictor += gain[...,None]*y[t].conj()[:,None,:]
        inverse = (inverse-gain[...,None]*direction.conj()[:,None,:])/decay
    return y


def spatial(x):
    """Compare Souden and Wiener estimates from identical recursive statistics."""
    noise = np.mean(outer(x[:setup]),axis=0)
    floor = np.diagonal(noise,axis1=-2,axis2=-1).real
    excess = np.maximum(abs(x)**2-floor,0.)
    mask = excess**2/(np.sum(excess**2,axis=-1,keepdims=True)+1e-18)
    moment = outer(x)
    cov = [signal.lfilter([.06],[1,-.94],mask[...,i,None,None]*moment,axis=0)
           for i in range(2)]
    mvdr, mwf = np.zeros_like(x), np.zeros_like(x)
    for i, target in enumerate(cov):
        noise_cov = cov[1-i]+noise
        load = .01*trace(noise_cov)+1e-11
        interference = noise_cov+load[...,None,None]*np.eye(2)
        matrix = np.linalg.solve(interference,target)
        beam = matrix[...,i]/(trace(matrix)[...,None]+1e-12)
        wiener = np.linalg.solve(interference+target,target)[...,i]
        mvdr[...,i] = np.sum(beam.conj()*x,axis=-1)
        mwf[...,i] = np.sum(wiener.conj()*x,axis=-1)
    return mvdr,mwf,mask


def compare(tracks):
    """No clean signals or room parameters are supplied to the filters."""
    _,_,spec = signal.stft(tracks.astype(float),**stft)
    x = spec.transpose(2,1,0)

    def decode(y):
        return signal.istft(y.transpose(2,1,0),**stft)[1][:,:tracks.shape[1]]

    yield 'auxiva',decode(auxiva(x))
    yield 'wpe',decode(wpe(x))
    beam,wiener,_ = spatial(x)
    yield 'mvdr',decode(beam)
    yield 'mwf',decode(wiener)
    rms = np.sqrt(np.mean(abs(x[:setup])**2,axis=(0,1))+1e-12)
    gains = np.clip(np.sqrt(rms.prod())/rms,.5,2)
    calibrated = x*gains
    yield 'calibrated',decode(spatial(calibrated)[0])
    beam,wiener,mask = spatial(wpe(calibrated))
    yield 'hybrid',decode(mask*beam+(1-mask)*wiener)
