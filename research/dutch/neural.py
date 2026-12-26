"""Optional Dutch speech synthesis with local, verified ONNX voices."""
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from piper_tts import PiperConfig, PiperVoice, SynthesisConfig
from scipy.signal import resample_poly


def voice(model):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(model),options,providers=['CPUExecutionProvider'])
    config = PiperConfig.from_dict(json.loads(Path(str(model)+'.json').read_text()))
    return PiperVoice(session=session,config=config)


def pairs(root,lines,rate):
    ort.set_seed(804)
    voices = [voice(root/(name+'-medium.onnx')) for name in ('nl_NL-alex','nl_BE-nathalie')]
    config = SynthesisConfig(noise_scale=0.0,noise_w_scale=0.0)
    for dialogue in lines:
        pair = []
        for model,text in zip(voices,dialogue):
            raw = np.concatenate([c.audio_float_array for c in model.synthesize(text,config)])
            pair.append((resample_poly(raw.astype(float),rate,model.config.sample_rate),text))
        yield pair
