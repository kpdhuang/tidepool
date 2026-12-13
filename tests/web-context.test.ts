import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectWebContext, extractSearchQuery, formatSearchResults } from '../src/app/web-context.js';

test('识别搜索意图', () => {
  assert.equal(extractSearchQuery('搜一下 今天的新闻'), '今天的新闻');
  assert.equal(extractSearchQuery('帮我查一下 deepseek 价格'), 'deepseek 价格');
  assert.equal(extractSearchQuery('查一下'), null);
  assert.equal(extractSearchQuery('你好啊'), null);
  assert.equal(extractSearchQuery('搜索：树莓派 散热'), '树莓派 散热');
});

test('格式化搜索结果', () => {
  const text = formatSearchResults([
    { title: '标题一', url: 'https://a.example', snippet: '摘要一' },
    { title: '标题二', url: 'https://b.example', snippet: '摘要二' },
  ]);
  assert.ok(text.includes('1. 标题一'));
  assert.ok(text.includes('https://a.example'));
});

test('没有搜索意图时不调用搜索', async () => {
  let called = 0;
  const fake = {
    search: async () => {
      called += 1;
      return [{ title: 't', url: 'u', snippet: 's' }];
    },
  };
  assert.equal(await collectWebContext('你好', fake), undefined);
  assert.equal(called, 0);
  const ctx = await collectWebContext('搜一下 天气', fake);
  assert.ok(ctx?.includes('t'));
  assert.equal(called, 1);
});

test('当场查：疑问句里的陌生词也能推断出来', async () => {
  const { inferSearchQuery } = await import('../src/app/web-context.js');
  assert.equal(inferSearchQuery('MCP是什么'), 'MCP');
  assert.equal(inferSearchQuery('什么是 MCP'), 'MCP');
  assert.equal(inferSearchQuery('你知道 LM Studio 吗'), 'LM Studio');
  assert.equal(inferSearchQuery('「量子纠缠」是什么'), '量子纠缠');
  assert.equal(inferSearchQuery('为什么天是蓝的'), '为什么天是蓝的');
  assert.equal(inferSearchQuery('固态电池怎么样'), '固态电池');
  // 泛泛的话不要乱查
  assert.equal(inferSearchQuery('这是什么'), null);
  assert.equal(inferSearchQuery('今天好累'), null);
  assert.equal(inferSearchQuery(''), null);
  // 显式搜索保持原样
  assert.equal(inferSearchQuery('搜一下 天气'), '天气');
});
