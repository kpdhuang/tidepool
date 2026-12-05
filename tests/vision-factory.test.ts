import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVision } from '../src/composition/vision.js';
import type { TidepoolConfig } from '../src/config.js';

type VisionConfig = TidepoolConfig['vision'];

function config(partial: Partial<VisionConfig>): VisionConfig {
  return { provider: 'ocr', model: 'm', baseUrl: 'http://127.0.0.1:1', ...partial };
}

test('provider=off 时没有识图', () => {
  assert.equal(createVision(config({ provider: 'off' })), undefined);
});

test('每种 provider 都能造出可用的 describe', () => {
  for (const provider of ['ocr', 'florence', 'blip', 'ollama'] as const) {
    const vision = createVision(config({ provider }));
    assert.equal(typeof vision?.describe, 'function', provider);
  }
});

test('openai provider 用配置或环境变量里的 key', () => {
  assert.ok(createVision(config({ provider: 'openai', apiKey: 'k' })));
  assert.ok(createVision(config({ provider: 'openai' }), { visionApiKey: 'env-key' }));
});
