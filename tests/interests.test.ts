import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BilibiliSource } from '../src/interest/bilibili.js';
import { addInterest, loadProfile } from '../src/interest/profile.js';
import { pickItem, scoreItem } from '../src/interest/select.js';
import { OpsHandler } from '../src/app/ops.js';

test('兴趣档案默认值与追加', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-interest-'));
  const file = join(dir, 'interests.json');
  const profile = await loadProfile(file);
  assert.ok(profile.likes.includes('科技'));
  await addInterest('like', '猫', file);
  await addInterest('dislike', '八卦', file);
  const next = await loadProfile(file);
  assert.ok(next.likes.includes('猫'));
  assert.ok(next.dislikes.includes('八卦'));
  await rm(dir, { recursive: true, force: true });
});

test('兴趣选择：匹配加分、讨厌扣分、看过排除', () => {
  const profile = { v: 1 as const, likes: ['科技'], dislikes: ['八卦'], updatedAt: '' };
  const tech = {
    id: 'a',
    title: '科技区新东西',
    url: 'https://x/a',
    source: 'bilibili',
    views: 2_000_000,
    durationSeconds: 300,
  };
  const gossip = {
    id: 'b',
    title: '八卦',
    url: 'https://x/b',
    source: 'bilibili',
  };
  assert.ok(scoreItem(tech, profile) > 0);
  assert.ok(scoreItem(gossip, profile) < 0);
  assert.equal(pickItem([tech, gossip], profile, [])?.id, 'a');
  assert.equal(pickItem([tech], profile, ['a']), null);
});

test('B 站源映射与去重', async () => {
  const fetchImpl = async (url: string | URL | Request) => {
    const href = String(url);
    const list =
      href.includes('popular')
        ? [
            { bvid: 'BV1', title: '科技视频', tname: '科技', owner: { name: 'up' }, stat: { view: 1000 } },
          ]
        : [
            { bvid: 'BV1', title: '科技视频', tname: '科技' },
            { bvid: 'BV2', title: '游戏视频', tname: '游戏' },
          ];
    return {
      ok: true,
      json: async () => ({ code: 0, data: { list } }),
    } as Response;
  };
  const source = new BilibiliSource({ fetchImpl: fetchImpl as unknown as typeof fetch });
  const items = await source.fetch();
  assert.equal(items.length, 2);
  const first = items.find((item) => item.id === 'BV1');
  assert.equal(first?.url, 'https://www.bilibili.com/video/BV1');
  assert.equal(first?.author, 'up');
});

test('!like / !interests 会写兴趣档案', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-interest-'));
  const file = join(dir, 'interests.json');
  const ops = new OpsHandler({ exec: async () => ({ stdout: '', stderr: '' }), interestsPath: file });
  const liked = await ops.handle('!like 猫咪');
  assert.equal(liked.ok, true);
  const listed = await ops.handle('!interests');
  assert.ok(listed.text.includes('猫咪'));
  await rm(dir, { recursive: true, force: true });
});
