import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildFfmpegArgs } from '../src/adapters/speaker/effects.js';
import { clampPitch, clampVolume, readSpeakerState, writeSpeakerState } from '../src/adapters/speaker/state.js';
import { cleanSpeechText } from '../src/adapters/speaker/text.js';
import type { SpeakerState } from '../src/adapters/speaker/types.js';

test('MOSS 预设会加降调/低频/低通/回声，普通预设不加', () => {
  const moss = buildFfmpegArgs({ preset: 'moss', pitch: 0, volume: 100, leadInMs: 300 }, 'in.wav', 'out.wav');
  const filter = moss[moss.indexOf('-af') + 1] ?? '';
  assert.ok(filter.includes('rubberband=pitch=0.8'));
  assert.ok(filter.includes('bass=g=2'));
  assert.ok(filter.includes('lowpass=f=4800'));
  assert.ok(filter.includes('adelay=300:all=1'));
  assert.equal(moss[moss.length - 1], 'out.wav');

  const normal = buildFfmpegArgs({ preset: 'normal', pitch: 0, volume: 25, leadInMs: 1500 }, 'in.wav', 'out.wav');
  const normalFilter = normal[normal.indexOf('-af') + 1] ?? '';
  assert.ok(!normalFilter.includes('rubberband'));
  assert.ok(normalFilter.includes('volume=0.25'));
});

test('额外变调按半音换算', () => {
  const args = buildFfmpegArgs({ preset: 'normal', pitch: 12, volume: 50, leadInMs: 0 }, 'i', 'o');
  const filter = args[args.indexOf('-af') + 1] ?? '';
  assert.ok(filter.includes('rubberband=pitch=2.0000'));
});

test('音量/音高会被夹在范围内', () => {
  assert.equal(clampVolume(120), 100);
  assert.equal(clampVolume(-5), 0);
  assert.equal(clampVolume(33.6), 34);
  assert.equal(clampPitch(99), 12);
  assert.equal(clampPitch(-99), -12);
});

test('运行时状态能写能读，文件不在就是空', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-speaker-'));
  const file = join(dir, 'speaker.json');
  assert.deepEqual(await readSpeakerState(file), {});

  const state: SpeakerState = {
    enabled: true,
    volume: 100,
    pitch: 0,
    engine: 'sherpa',
    kokoroVoice: 'zf_002',
    sherpaSpeaker: 100,
    preset: 'moss',
  };
  await writeSpeakerState(file, state);
  assert.deepEqual(await readSpeakerState(file), state);
  assert.equal((await readFile(file, 'utf8')).includes('"moss"'), true);
});

test('念之前会去掉代码、链接和英文', () => {
  const text = cleanSpeechText('看这个 ```js\nlet a=1\n``` https://x.com API 你好');
  assert.ok(!text.includes('let'));
  assert.ok(!text.includes('http'));
  assert.ok(!text.includes('API'));
  assert.ok(text.includes('你好'));
  assert.ok(text.endsWith('。'));
});
