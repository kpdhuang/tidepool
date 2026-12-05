import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FallbackVision } from '../src/adapters/vision/fallback.js';
import { OllamaVision } from '../src/adapters/vision/ollama.js';
import type { VisionPort } from '../src/ports/vision.js';

test('OllamaVision 把图片编码进请求并返回描述', async () => {
  let chatBody: { messages?: { images?: unknown[] }[] } | undefined;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    if (url.includes('/api/chat')) {
      chatBody = JSON.parse(String(init?.body)) as typeof chatBody;
      return new Response(JSON.stringify({ message: { content: '一只鱼在敲键盘' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
  };

  const vision = new OllamaVision({ fetchImpl, timeoutMs: 1000 });
  const text = await vision.describe([{ url: 'https://example.com/a.png' }], '看看');
  assert.equal(text, '一只鱼在敲键盘');
  assert.equal(chatBody?.messages?.[0]?.images?.length, 1);
});

test('FallbackVision 在主识图器为空时使用兜底', async () => {
  const primary: VisionPort = { describe: async () => '' };
  const fallback: VisionPort = { describe: async () => 'OCR 文字' };
  const vision = new FallbackVision(primary, fallback);
  assert.equal(await vision.describe([{ url: 'https://example.com/a.png' }]), 'OCR 文字');
});

import { OpenAIVision } from '../src/adapters/vision/openai.js';

test('OpenAIVision 走 OpenAI 兼容视觉接口', async () => {
  let body: { messages?: { content?: Array<{ type?: string }> }[] } | undefined;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    if (url.includes('/chat/completions')) {
      body = JSON.parse(String(init?.body)) as typeof body;
      return new Response(JSON.stringify({ choices: [{ message: { content: '一张电路板照片' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { status: 200 });
  };

  const vision = new OpenAIVision({ baseUrl: 'https://example.com/v1', apiKey: 'k', fetchImpl, timeoutMs: 1000 });
  const text = await vision.describe([{ url: 'https://example.com/a.jpg' }], '看看');
  assert.equal(text, '一张电路板照片');
  assert.ok(body?.messages?.[0]?.content?.some((part) => part.type === 'image_url'));
});

import { BlipVision } from '../src/adapters/vision/blip.js';
import { CompositeVision } from '../src/adapters/vision/composite.js';

test('BlipVision 走本地 /describe 并合并 OCR', async () => {
  let body: { images?: unknown[] } | undefined;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    if (url.includes('11435/describe')) {
      body = JSON.parse(String(init?.body)) as typeof body;
      return new Response(JSON.stringify({ text: '一只猫在笑' }), { status: 200 });
    }
    return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
  };
  const vision = new BlipVision({ fetchImpl, timeoutMs: 1000 });
  const text = await vision.describe([{ url: 'https://example.com/a.png' }]);
  assert.equal(text, '一只猫在笑');
  assert.equal(body?.images?.length, 1);

  const composite = new CompositeVision([
    { describe: async () => '一只猫在笑' },
    { describe: async () => '图上有字' },
  ]);
  assert.equal(await composite.describe([{ url: 'https://example.com/a.png' }]), '一只猫在笑\n图上有字');
});

import { cleanReadableText } from '../src/adapters/vision/text-quality.js';

test('组合识图会丢掉 OCR 随机噪声', () => {
  const text = cleanReadableText(
    'a girl with long blue hair and a white dress\nT Nyy\n wy Po \\\nUe : ” ~ 7 “vo\noe VE » gr 38 39 — ial a 心包 Sp ce\n才接话，接上就顺着话题聊',
  );
  assert.ok(text.includes('a girl with long blue hair'));
  assert.ok(text.includes('才接话'));
  assert.ok(!text.includes('Nyy'));
  assert.ok(!text.includes('wy Po'));
  assert.ok(!text.includes('心包'));
});

import { FlorenceVision } from '../src/adapters/vision/florence.js';

test('FlorenceVision 走本地详细描述接口', async () => {
  let body: { images?: unknown[] } | undefined;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    if (url.includes('11435/describe')) {
      body = JSON.parse(String(init?.body)) as typeof body;
      return new Response(JSON.stringify({ text: '一个蓝发白裙的女孩站在窗边，表情有点困' }), { status: 200 });
    }
    return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
  };
  const vision = new FlorenceVision({ fetchImpl, timeoutMs: 1000 });
  const text = await vision.describe([{ url: 'https://example.com/a.png' }]);
  assert.ok(text.includes('蓝发白裙'));
  assert.equal(body?.images?.length, 1);
});
