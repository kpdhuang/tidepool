import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BilibiliReader } from '../src/adapters/bilibili/reader.js';

const bv = 'BV1GJ411x7h7';

function fakeFetch(withSubtitle: boolean): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/view?')) {
      return new Response(JSON.stringify({
        code: 0,
        data: {
          bvid: bv, aid: 1, cid: 2, title: '测试视频', desc: '简介', duration: 155,
          tname: '科技', owner: { name: 'UP' }, stat: { view: 1234 },
        },
      }));
    }
    if (url.includes('/tags?')) {
      return new Response(JSON.stringify({ code: 0, data: [{ tag_name: '测试' }] }));
    }
    if (url.includes('/player/v2')) {
      return new Response(JSON.stringify({
        code: 0,
        data: { subtitle: { subtitles: withSubtitle ? [{ lan: 'ai-zh', subtitle_url: 'https://sub.example/x.json' }] : [] } },
      }));
    }
    if (url.includes('sub.example')) {
      return new Response(JSON.stringify({ body: [{ content: '第一句字幕' }, { content: '第二句字幕' }] }));
    }
    if (url.includes('/x/v2/reply')) {
      return new Response(JSON.stringify({ code: 0, data: { replies: [{ content: { message: '热评一句' } }] } }));
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
}

test('B站链接读取：标题、字幕、热评', async () => {
  const reader = new BilibiliReader({ fetchImpl: fakeFetch(true), credentialsPath: '/nonexistent' });
  const note = await reader.describe(`看看这个 https://www.bilibili.com/video/${bv}`);
  assert.ok(note?.includes('测试视频'));
  assert.ok(note?.includes('第一句字幕'));
  assert.ok(note?.includes('热评一句'));
  assert.ok(note?.includes('UP'));
});

test('无字幕时明确说明只能看简介和热评', async () => {
  const reader = new BilibiliReader({ fetchImpl: fakeFetch(false), credentialsPath: '/nonexistent' });
  const note = await reader.describe(bv);
  assert.ok(note?.includes('平台字幕：无'));
});

import { BilibiliBridge } from '../src/adapters/bilibili/bridge.js';

test('BiliBridge 搜索桥解析结果', async () => {
  const bridge = new BilibiliBridge({
    run: async () => JSON.stringify({ items: [{ bvid: 'BV1', title: '猫猫', author: 'up', play: 10 }] }),
  });
  const items = await bridge.search('猫');
  assert.equal(items.length, 1);
  assert.equal(items[0]?.url, 'https://www.bilibili.com/video/BV1');
});
