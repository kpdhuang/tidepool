#!/usr/bin/env python3
import json
import os
import sys

from faster_whisper import WhisperModel

path = sys.argv[1]
model = WhisperModel(
    'base',
    device='cpu',
    compute_type='int8',
    download_root=os.environ.get('ASR_MODEL_DIR', os.path.expanduser('~/.dsh/bilibili/models')),
)
segments, _info = model.transcribe(path, language='zh', vad_filter=True)
text = ''.join(segment.text for segment in segments).strip()
print(json.dumps({'text': text}, ensure_ascii=False))
