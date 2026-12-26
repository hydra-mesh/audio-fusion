"""Finite behavior on degenerate inputs and no late lookahead after initialization."""
import numpy as np
from research.methods.filters import compare

rng = np.random.default_rng(42)
samples = rng.normal(0,.05,(2,32000))
for trial in (np.zeros_like(samples), np.stack([samples[0]]*2),
              np.stack([samples[0],np.zeros_like(samples[1])])):
    for name,y in compare(trial):
        assert y.shape == trial.shape and np.isfinite(y).all(), name
        if not trial.any():
            assert not y.any(), name

outputs = dict(compare(samples))
samples[:,24000:] *= -1
for name,y in compare(samples):
    # Both terms of an overlap-add sample can depend on the next 40 ms.
    np.testing.assert_allclose(outputs[name][:,:24000-640], y[:,:24000-640], atol=1e-10,rtol=0)
    print(name,'passed')
