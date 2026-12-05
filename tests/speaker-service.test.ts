import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SpeakerService } from '../src/adapters/speaker/piper.js';
import type { SpeakerConfig } from '../src/adapters/speaker/types.js';

function config(sherpaUrl: string, overrides: Partial<SpeakerConfig> = {}): SpeakerConfig {
  return {
    enabled: true,
    device: 'plughw:0,7',
    volume: 100,
    pitch: 0,
    piper: '/bin/piper',
    model: '/tmp/model.onnx',
    maxChars: 160,
    engine: 'sherpa',
    kokoroVoice: 'zf_001',
    sherpaPython: '/bin/python',
    sherpaScript: '/tmp/tts.py',
    sherpaSpeaker: 100,
    sherpaUrl,
    preset: 'moss',
    kokoroPython: '/bin/python',
    kokoroScript: '/tmp/kokoro.py',
    ...overrides,
  };
}

/** 起一个假 TTS 服务，返回一段假 wav 字节。 */
async function fakeTts(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'audio/wav' });
    response.end(Buffer.from('RIFFfake-wav-bytes'));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('sherpa 合成后交给 aplay，用的是配置里的设备', async () => {
  const tts = await fakeTts();
  const calls: string[][] = [];
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-speaker-'));
  const service = new SpeakerService(config(tts.url), {
    statePath: join(dir, 'speaker.json'),
    wakeDisplay: async () => undefined,
    run: async (file, args) => {
      calls.push([file, ...args]);
    },
  });
  await service.init();
  assert.equal(await service.speak('你好呀'), true);

  for (let i = 0; i < 50 && !calls.some((call) => call[0] === 'aplay'); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const aplay = calls.find((call) => call[0] === 'aplay');
  assert.ok(aplay);
  assert.ok(aplay.includes('plughw:0,7'));
  await tts.close();
});

test('关掉音箱模式就不出声，强制模式仍可念', async () => {
  const tts = await fakeTts();
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-speaker-'));
  const service = new SpeakerService(config(tts.url, { enabled: false }), {
    statePath: join(dir, 'speaker.json'),
    wakeDisplay: async () => undefined,
    run: async () => undefined,
  });
  await service.init();
  assert.equal(await service.speak('你好'), false);
  assert.equal(await service.speak('你好', true), true);
  assert.equal(await service.speak('   '), false);
  await tts.close();
});

test('改音量会写进 data/speaker.json 那种状态文件', async () => {
  const tts = await fakeTts();
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-speaker-'));
  const statePath = join(dir, 'speaker.json');
  const service = new SpeakerService(config(tts.url, { enabled: false }), { statePath });
  await service.init();
  await service.setVolume(33.4);
  await service.setPreset('moss');
  const { readSpeakerState } = await import('../src/adapters/speaker/state.js');
  const state = await readSpeakerState(statePath);
  assert.equal(state.volume, 33);
  assert.equal(state.preset, 'moss');
  await tts.close();
});
