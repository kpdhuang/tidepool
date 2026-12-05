#!/usr/bin/env python3
import os
import sys
import wave

import numpy as np
from kokoro_onnx import Kokoro
from misaki.zh import ZHG2P

voice = sys.argv[1]
output = sys.argv[2]
text = sys.stdin.read().strip()
if not text:
    sys.exit(0)

phonemes, _ = ZHG2P()(text)
kokoro = Kokoro(
    os.environ.get('KOKORO_MODEL', os.path.expanduser('~/.dsh/kokoro-zh/model_int8.onnx')),
    os.environ.get('KOKORO_VOICES', os.path.expanduser('~/.dsh/kokoro-zh/voices.npz')),
)
audio, rate = kokoro.create(phonemes, voice=voice, is_phonemes=True, speed=1.0)
pcm = (np.clip(audio, -1, 1) * 32767).astype('<i2')
with wave.open(output, 'wb') as handle:
    handle.setnchannels(1)
    handle.setsampwidth(2)
    handle.setframerate(rate)
    handle.writeframes(pcm.tobytes())
