#!/usr/bin/env python3
"""本机 Florence-2 详细图像描述服务；只监听 127.0.0.1:11435，不上传图片。"""
import base64
import io
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch
from PIL import Image
from transformers import AutoModelForCausalLM, AutoProcessor

MODEL_ID = os.environ.get("VISION_MODEL_ID", "microsoft/Florence-2-base")
HOST = "127.0.0.1"
PORT = 11435
TASK = "<MORE_DETAILED_CAPTION>"

torch.set_num_threads(2)
processor = AutoProcessor.from_pretrained(MODEL_ID, trust_remote_code=True)
model = AutoModelForCausalLM.from_pretrained(
    MODEL_ID, trust_remote_code=True, torch_dtype=torch.float32
)
model.eval()
lock = threading.Lock()


def caption(raw: str) -> str:
    image = Image.open(io.BytesIO(base64.b64decode(raw))).convert("RGB")
    image.thumbnail((768, 768))
    inputs = processor(text=TASK, images=image, return_tensors="pt")
    with lock, torch.no_grad():
        generated = model.generate(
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
            self._json(200, {"ok": True, "model": MODEL_ID})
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
