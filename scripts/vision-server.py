#!/usr/bin/env python3
"""本机 Florence-2 详细图像描述服务；只监听 127.0.0.1:11435，不上传图片。"""
import base64
import ctypes
import gc
import io
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch
from PIL import Image
from transformers import AutoModelForCausalLM, AutoProcessor

MODEL_ID = os.environ.get("VISION_MODEL_ID", "microsoft/Florence-2-base")
HOST = "127.0.0.1"
PORT = 11435
TASK = "<MORE_DETAILED_CAPTION>"

torch.set_num_threads(2)
# 图片描述一周只用十几次左右，模型常驻却要占 1.6G；空闲一段时间就卸掉，
# 下次请求再按需加载（客户端超时 120–180s，够模型重新起来）。
IDLE_SECONDS = int(os.environ.get("VISION_IDLE_SECONDS", "3600"))
processor = AutoProcessor.from_pretrained(MODEL_ID, trust_remote_code=True)
model = None
lock = threading.Lock()
last_used = time.monotonic()


def ensure_loaded():
    global model
    if model is None:
        model = AutoModelForCausalLM.from_pretrained(
            MODEL_ID, trust_remote_code=True, torch_dtype=torch.float32
        )
        model.eval()
    return model


def unload_if_idle():
    global model
    if model is not None and time.monotonic() - last_used > IDLE_SECONDS:
        model = None
        gc.collect()
        # torch 的分配器不会主动把页还给系统；不 trim 的话 RSS 还是 1.5G。
        try:
            ctypes.CDLL("libc.so.6").malloc_trim(0)
        except OSError:
            pass


def reaper():
    while True:
        time.sleep(60)
        with lock:
            unload_if_idle()


threading.Thread(target=reaper, daemon=True).start()


def caption(raw: str) -> str:
    global last_used
    image = Image.open(io.BytesIO(base64.b64decode(raw))).convert("RGB")
    image.thumbnail((768, 768))
    inputs = processor(text=TASK, images=image, return_tensors="pt")
    with lock, torch.no_grad():
        current = ensure_loaded()
        last_used = time.monotonic()
        generated = current.generate(
            input_ids=inputs["input_ids"],
            pixel_values=inputs["pixel_values"],
            max_new_tokens=128,
            num_beams=3,
        )
    text = processor.batch_decode(generated, skip_special_tokens=False)[0]
    parsed = processor.post_process_generation(text, task=TASK, image_size=image.size)
    return (parsed.get(TASK) or "").strip()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self._json(200, {"ok": True, "model": MODEL_ID, "loaded": model is not None})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/describe":
            self._json(404, {"error": "not found"})
            return
        try:
            length = int(self.headers.get("content-length", "0"))
            data = json.loads(self.rfile.read(length) or b"{}")
            images = data.get("images") or []
            text = " ".join(filter(None, (caption(item) for item in images[:3]))).strip()
            self._json(200, {"text": text[:1500]})
        except Exception as exc:  # noqa: BLE001
            self._json(500, {"error": str(exc)[:300]})


if __name__ == "__main__":
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
