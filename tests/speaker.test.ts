import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SpeakerService, cleanSpeechText } from '../src/adapters/speaker/piper.js';
import { OpsHandler } from '../src/app/ops.js';
import type { SpeakerService as SpeakerType } from '../src/adapters/speaker/piper.js';

test('音箱文本会去掉代码块和链接', () => {
  const text = cleanSpeechText('看这个 https://example.com ```js\nconst a=1\n``` 你好');
  assert.ok(text.includes('你好'));
  assert.ok(!text.includes('http'));
  assert.ok(!text.includes('const'));
});

test('英文会被跳过并留停顿', () => {
  const text = cleanSpeechText('这是 API token，你好。');
  assert.ok(!text.includes('API'));
  assert.ok(!text.includes('token'));
  assert.ok(text.includes('你好'));
});

test('音箱模式开关与播放队列', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-speaker-'));
  const calls: string[] = [];
  const speaker = new SpeakerService(
    {
      enabled: false,
      device: 'plughw:1,0',
      volume: 70,
      pitch: 0,
      piper: '/bin/piper',
      model: '/model.onnx',
      maxChars: 80,
      engine: 'piper',
      kokoroVoice: 'zf_001',
      kokoroPython: '/python',
      kokoroScript: '/kokoro.py',
      sherpaPython: '/python',
      sherpaScript: '/sherpa.py',
      sherpaSpeaker: 100,
      sherpaUrl: 'http://127.0.0.1:11436',
      preset: 'normal',
    },
    {
      statePath: join(dir, 'speaker.json'),
      run: async (file) => { calls.push(file); },
    },
  );
  await speaker.init();
  assert.equal(await speaker.speak('你好'), false);
  await speaker.setEnabled(true);
  assert.equal(await speaker.speak('你好'), true);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(calls, ['/bin/piper', 'aplay']);
  await rm(dir, { recursive: true, force: true });
});

test('!speak 和 !voice 走音箱服务', async () => {
  let enabled = false;
  const fake = {
    speak: async () => true,
    wakeNow: async () => undefined,
    setEnabled: async (value: boolean) => { enabled = value; },
    isEnabled: () => enabled,
    getVolume: () => 70,
    setVolume: async () => undefined,
    getEngine: () => 'piper',
    getKokoroVoice: () => 'zf_001',
    getPreset: () => 'normal',
    getSherpaSpeaker: () => 100,
    setSherpaSpeaker: async () => undefined,
    setEngine: async () => undefined,
    setKokoroVoice: async () => undefined,
    setPreset: async () => undefined,
  } as unknown as SpeakerType;
  const ops = new OpsHandler({ exec: async () => ({ stdout: '', stderr: '' }), speaker: fake });
  assert.equal((await ops.handle('!voice on')).ok, true);
  assert.equal(enabled, true);
  assert.equal((await ops.handle('!speak 你好')).ok, true);
  assert.equal((await ops.handle('!voice status')).text.includes('开'), true);
});
