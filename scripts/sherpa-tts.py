#!/usr/bin/env python3
import os
import sys
import wave

import numpy as np
import sherpa_onnx

sid = int(sys.argv[1])
output = sys.argv[2]
text = sys.stdin.read().strip()
if not text:
    sys.exit(0)

D = os.environ.get('SHERPA_MODEL_DIR', os.path.expanduser('~/.dsh/sherpa/vits-zh-aishell3'))
config = sherpa_onnx.OfflineTtsConfig(
    model=sherpa_onnx.OfflineTtsModelConfig(
        vits=sherpa_onnx.OfflineTtsVitsModelConfig(
            model=f'{D}/vits-aishell3.onnx',
            lexicon=f'{D}/lexicon.txt',
            tokens=f'{D}/tokens.txt',
        ),
        num_threads=4,
    ),
    rule_fsts=f'{D}/date.fst,{D}/number.fst',
    max_num_sentences=10,
)
tts = sherpa_onnx.OfflineTts(config)
audio = tts.generate(text, sid=sid, speed=1.0)
samples = np.asarray(audio.samples)
pcm = (np.clip(samples, -1, 1) * 32767).astype('<i2')
with wave.open(output, 'wb') as handle:
    handle.setnchannels(1)
    handle.setsampwidth(2)
    handle.setframerate(audio.sample_rate)
    handle.writeframes(pcm.tobytes())
