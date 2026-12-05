#!/usr/bin/env python3
import io
import json
import os
import re
import subprocess
import tempfile
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import sherpa_onnx

D = os.environ.get('SHERPA_MODEL_DIR', os.path.expanduser('~/.dsh/sherpa/vits-zh-aishell3'))
TARGET_RATE = 24000
PIPER = os.environ.get('PIPER_BIN', os.path.expanduser('~/.dsh/tts-venv/bin/piper'))
EN_MODEL = os.environ.get('PIPER_MODEL', os.path.expanduser('~/.dsh/tts/en_US-ryan-high.onnx'))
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
lock = threading.Lock()


PAUSES = {
    '。': 0.6, '！': 0.6, '？': 0.6, '!': 0.6, '?': 0.6, '.': 0.55,
    '；': 0.4, ';': 0.4,
    '，': 0.25, ',': 0.25, '、': 0.25,
    '：': 0.3, ':': 0.3,
    '…': 0.4,
    '\n': 0.7,
}


def pause_after(part):
    for char in reversed(part):
        if char in PAUSES:
            return PAUSES[char]
        if not char.isspace():
            break
    return 0.2


def resample(samples, rate):
    samples = np.asarray(samples, dtype=np.float32)
    if rate == TARGET_RATE or len(samples) == 0:
        return samples
    target_len = int(len(samples) * TARGET_RATE / rate)
    return np.interp(
        np.linspace(0, len(samples) - 1, target_len),
        np.arange(len(samples)),
        samples,
    ).astype(np.float32)


def sherpa_audio(text, speaker):
    audio = tts.generate(text, sid=int(speaker), speed=1.0)
    return resample(audio.samples, audio.sample_rate)


def piper_audio(text):
    path = ''
    try:
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as handle:
            path = handle.name
        subprocess.run(
            [PIPER, '-m', EN_MODEL, '-f', path],
            input=text.encode('utf-8'),
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        with wave.open(path, 'rb') as handle:
            rate = handle.getframerate()
            raw = handle.readframes(handle.getnframes())
        samples = np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0
        return resample(samples, rate)
    finally:
        if path:
            try:
                os.unlink(path)
            except OSError:
                pass


CJK = re.compile(r'[\u4e00-\u9fff]')
LATIN = re.compile(r'[A-Za-z]')
ENGLISH_RUN = re.compile(r"([A-Za-z][A-Za-z0-9'’._+-]*(?:\s+[A-Za-z][A-Za-z0-9'’._+-]*)*)")


def pieces_for(part, speaker):
    if not CJK.search(part):
        return [piper_audio(part)] if LATIN.search(part) else []
    pieces = []
    for chunk in ENGLISH_RUN.split(part):
        chunk = chunk.strip()
        if not chunk:
            continue
        if LATIN.search(chunk) and not CJK.search(chunk):
            pieces.append(piper_audio(chunk))
        else:
            pieces.append(sherpa_audio(chunk, speaker))
    return pieces


PAUSES = {
    '。': 0.6, '！': 0.6, '？': 0.6, '!': 0.6, '?': 0.6, '.': 0.55,
    '；': 0.4, ';': 0.4,
    '，': 0.25, ',': 0.25, '、': 0.25,
    '：': 0.3, ':': 0.3,
    '…': 0.4,
    '\n': 0.7,
}


def pause_after(part):
    for char in reversed(part):
        if char in PAUSES:
            return PAUSES[char]
        if not char.isspace():
            break
    return 0.2


def synthesize(text, speaker):
    parts = [part.strip() for part in re.split(r'(?<=[。！？!?；;，,、：:\n…])', text) if part.strip()]
    pieces = []
    with lock:
        for index, part in enumerate(parts):
            for samples in pieces_for(part, speaker):
                pieces.append(samples)
                pieces.append(np.zeros(int(TARGET_RATE * 0.08), dtype=np.float32))
            if index < len(parts) - 1:
                pieces.append(np.zeros(int(TARGET_RATE * pause_after(part)), dtype=np.float32))
    if not pieces:
        return b''
    samples = np.concatenate(pieces)
    pcm = (np.clip(samples, -1, 1) * 32767).astype('<i2')
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(TARGET_RATE)
        handle.writeframes(pcm.tobytes())
    return buffer.getvalue()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/health':
            self._json(200, {'ok': True})
        else:
            self._json(404, {'error': 'not found'})

    def do_POST(self):
        if self.path != '/tts':
            self._json(404, {'error': 'not found'})
            return
        try:
            length = int(self.headers.get('content-length', '0'))
            data = json.loads(self.rfile.read(length) or b'{}')
            text = str(data.get('text') or '').strip()
            speaker = int(data.get('speaker') or 100)
            if not text:
                self._json(400, {'error': 'empty text'})
                return
            body = synthesize(text, speaker)
            self.send_response(200)
            self.send_header('content-type', 'audio/wav')
            self.send_header('content-length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except Exception as exc:  # noqa: BLE001
            self._json(500, {'error': str(exc)[:300]})


if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1', 11436), Handler).serve_forever()
