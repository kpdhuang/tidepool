import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enrichMessage, type EnrichDeps } from '../src/app/enrich.js';
import type { Message } from '../src/core/types.js';
import type { StickerPipeline } from '../src/stickers/pipeline.js';
import type { VisionPort } from '../src/ports/vision.js';
import type { LocalAsr } from '../src/adapters/asr/local.js';
import type { BilibiliReader } from '../src/adapters/bilibili/reader.js';

const owner = '1000000001';
const botId = '1000000002';
const identity = { ownerIds: [owner] };

function message(partial: Partial<Message>): Message {
  return {
    v: 1,
    id: 'm',
    channel: 'mock',
    chatType: 'private',
    chatId: owner,
    senderId: owner,
    text: '',
    mentions: [],
    at: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

function vision(description: string): VisionPort {
  return { describe: async () => description };
}

function stickers(skipped: boolean, description = ''): StickerPipeline {
  return {
    consider: async () => ({ skipped, description, reason: 'low-score' }),
    pickReply: async () => null,
  } as unknown as StickerPipeline;
}

test('纯文字原样返回', async () => {
  const deps: EnrichDeps = { identity };
  const result = await enrichMessage(deps, message({ text: '在吗' }));
  assert.equal(result.text, '在吗');
  assert.equal(result.skip, false);
  assert.equal(result.imageDescription, '');
});

test('群聊里没人叫她的纯图直接跳过', async () => {
  const deps: EnrichDeps = {
    identity,
    botId,
    aliases: ['她'],
    stickers: stickers(true),
    vision: vision('一只猫'),
  };
  const result = await enrichMessage(
    deps,
    message({ chatType: 'group', chatId: 'g', senderId: '111', text: '', images: [{ url: 'u' }] }),
  );
  assert.equal(result.skip, true);
});

test('被叫时低分图也强制识别', async () => {
  const deps: EnrichDeps = {
    identity,
    botId,
    aliases: ['她'],
    stickers: stickers(true),
    vision: vision('一只猫'),
  };
  const result = await enrichMessage(
    deps,
    message({ chatType: 'group', chatId: 'g', senderId: '111', text: '她看这个', images: [{ url: 'u' }] }),
  );
  assert.equal(result.skip, false);
  assert.equal(result.imageDescription, '一只猫');
  assert.ok(result.text.includes('[图片内容] 一只猫'));
});

test('语音转写与 B 站摘要会拼在后面', async () => {
  const deps: EnrichDeps = {
    identity,
    asr: { transcribe: async () => '明天降温' } as unknown as LocalAsr,
    bilibili: { describe: async () => '[B站] 标题：测试' } as unknown as BilibiliReader,
  };
  const result = await enrichMessage(
    deps,
    message({ text: 'https://b23.tv/xxx', voices: [{ url: 'v' }] }),
  );
  assert.ok(result.text.includes('[语音内容] 明天降温'));
  assert.ok(result.text.includes('[B站] 标题：测试'));
});
