import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inspectImage } from '../src/stickers/metadata.js';
import { coarseFilter } from '../src/stickers/coarse.js';
import { heuristicSignal, weightedScore } from '../src/stickers/score.js';
import { StickerStore } from '../src/stickers/store.js';
import { HeuristicTagger } from '../src/stickers/tagger.js';
import { StickerPipeline, DEFAULT_STICKER_CONFIG } from '../src/stickers/pipeline.js';
import type { Message, StickerRecord } from '../src/core/types.js';
import type { VisionPort } from '../src/ports/vision.js';

function png(width = 200, height = 200, bytes = 6000): Buffer {
  const buffer = Buffer.alloc(Math.max(24, bytes));
  buffer[0] = 0x89;
  buffer[1] = 0x50;
  buffer[2] = 0x4e;
  buffer[3] = 0x47;
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

function message(text: string, file: string, chatType: 'private' | 'group' = 'group'): Message {
  return {
    v: 1,
    id: `m_${Math.random()}`,
    channel: 'mock',
    chatType,
    chatId: 'c1',
    senderId: '1000000001',
    text,
    mentions: [],
    images: [{ file }],
    at: '2026-12-01T04:00:00.000Z',
  };
}

test('图片头解析 PNG 尺寸', () => {
  const meta = inspectImage(png(240, 180));
  assert.equal(meta.mime, 'image/png');
  assert.equal(meta.width, 240);
  assert.equal(meta.height, 180);
});

test('粗筛挡掉太小、太窄、未知格式', () => {
  assert.equal(coarseFilter(inspectImage(png(200, 200, 6000))).ok, true);
  assert.equal(coarseFilter(inspectImage(png(200, 200, 100))).ok, false);
  assert.equal(coarseFilter(inspectImage(png(900, 100, 6000))).ok, false);
});

test('兴趣评分：有文字的方图更容易过阈值', () => {
  const signal = heuristicSignal(inspectImage(png(200, 200)), '哈哈哈哈');
  const score = weightedScore(signal);
  assert.ok(score >= 0.55);
  const quiet = weightedScore(heuristicSignal(inspectImage(png(640, 360)), ''));
  assert.ok(quiet < 0.55);
});

test('表情包存储去重与随机取', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-stickers-'));
  const store = new StickerStore(join(dir, 'stickers.json'));
  const record: StickerRecord = {
    v: 1,
    id: 's1',
    hash: 'hash1',
    mime: 'image/png',
    width: 200,
    height: 200,
    bytes: 6000,
    tags: ['猫', '搞笑'],
    scores: { humor: 0.8, contrast: 0.5, replyability: 0.7, total: 0.69 },
    interest: 0.55,
    createdAt: '2026-12-01T00:00:00Z',
    uses: 0,
  };
  assert.equal(await store.append(record), true);
  assert.equal(await store.append(record), false);
  const picked = await store.pickRandom(['猫']);
  assert.equal(picked?.id, 's1');
  await rm(dir, { recursive: true, force: true });
});

test('流水线：高分图识图入库，低分群图跳过', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-pipeline-'));
  const file = join(dir, 'a.png');
  await writeFile(file, png(200, 200, 6000));
  let visionCalls = 0;
  const vision: VisionPort = {
    describe: async () => {
      visionCalls += 1;
      return '一只猫在笑';
    },
  };
  const store = new StickerStore(join(dir, 'stickers.json'));
  const pipeline = new StickerPipeline({
    store,
    tagger: new HeuristicTagger(),
    vision,
    config: { ...DEFAULT_STICKER_CONFIG, storePath: join(dir, 'stickers.json') },
    random: () => 0,
  });

  const considered = await pipeline.consider(message('哈哈哈哈', file, 'group'));
  assert.equal(considered.skipped, false);
  assert.ok(considered.sticker);
  assert.equal(visionCalls, 1);
  assert.equal((await store.all()).length, 1);

  const narrow = join(dir, 'narrow.png');
  await writeFile(narrow, png(900, 100, 6000));
  const skipped = await pipeline.consider(message('', narrow, 'group'));
  assert.equal(skipped.skipped, true);
  assert.equal(visionCalls, 1);

  await rm(dir, { recursive: true, force: true });
});

test('流水线：私聊低分仍识图但不入库', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-pipeline-'));
  const file = join(dir, 'small.png');
  await writeFile(file, png(80, 80, 6000));
  let visionCalls = 0;
  const pipeline = new StickerPipeline({
    store: new StickerStore(join(dir, 'stickers.json')),
    tagger: new HeuristicTagger(),
    vision: {
      describe: async () => {
        visionCalls += 1;
        return '一张小图';
      },
    },
    config: { ...DEFAULT_STICKER_CONFIG, storePath: join(dir, 'stickers.json') },
  });
  const result = await pipeline.consider(message('', file, 'private'));
  assert.equal(result.skipped, false);
  assert.equal(result.reason, 'described-only');
  assert.equal(visionCalls, 1);
  await rm(dir, { recursive: true, force: true });
});

test('表情包命令行：按标签取与统计', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-stickers-'));
  const store = new StickerStore(join(dir, 'stickers.json'));
  const base: StickerRecord = {
    v: 1,
    id: 's_cat',
    hash: 'h_cat',
    mime: 'image/png',
    bytes: 6000,
    tags: ['猫', '搞笑'],
    scores: { humor: 0.8, contrast: 0.5, replyability: 0.7, total: 0.69 },
    interest: 0.55,
    createdAt: '2026-12-01T00:00:00Z',
    uses: 0,
  };
  await store.append(base);
  const pipeline = new StickerPipeline({
    store,
    tagger: new HeuristicTagger(),
    config: { ...DEFAULT_STICKER_CONFIG, storePath: join(dir, 'stickers.json') },
    random: () => 0,
  });
  const byTag = await pipeline.pickRandom('猫');
  assert.equal(byTag?.id, 's_cat');
  const stats = await pipeline.stats();
  assert.equal(stats.count, 1);
  assert.ok(stats.tags.some((tag) => tag.startsWith('猫')));
  assert.ok(stats.avgScore > 0.6);
  await rm(dir, { recursive: true, force: true });
});

test('回复只选标签匹配的表情包', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-stickers-'));
  const store = new StickerStore(join(dir, 'stickers.json'));
  await store.append({
    v: 1,
    id: 's_cat',
    hash: 'h_cat',
    mime: 'image/png',
    bytes: 6000,
    tags: ['猫', '搞笑'],
    scores: { humor: 0.8, contrast: 0.5, replyability: 0.7, total: 0.69 },
    interest: 0.55,
    createdAt: '2026-12-01T00:00:00Z',
    uses: 0,
  });
  const pipeline = new StickerPipeline({
    store,
    tagger: new HeuristicTagger(),
    config: { ...DEFAULT_STICKER_CONFIG, storePath: join(dir, 'stickers.json') },
    random: () => 0,
  });
  assert.equal(await pipeline.pickReply('工作报表'), null);
  const cat = await pipeline.pickReply('一只猫在笑');
  assert.equal(cat?.id, 's_cat');
  await rm(dir, { recursive: true, force: true });
});
