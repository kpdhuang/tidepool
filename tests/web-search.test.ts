import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BingSearch, parseBingHtml } from '../src/adapters/web-search.js';

const FIXTURE = `
<html><body><ol id="b_results">
<li class="b_algo"><h2><a href="https://www.tianqi.com/beijing/today/">北京今天天气</a></h2><div class="b_caption"><p>北京今日实况 晴 12℃。</p></div></li>
<li class="b_algo"><h2><a href="https://www.bing.com/ck/a?!&amp;&amp;p=abc&amp;u=a1aHR0cHM6Ly9leGFtcGxlLmNvbS9h">示例 &amp; 结果</a></h2><p>摘要 &lt;b&gt;内容&lt;/b&gt;</p></li>
<li class="b_algo"><h2>没有链接的块</h2></li>
</ol></body></html>`;

test('解析 Bing 结果：标题、摘要、跳转还原', () => {
  const hits = parseBingHtml(FIXTURE);
  assert.equal(hits.length, 2);
  assert.equal(hits[0]?.title, '北京今天天气');
  assert.equal(hits[0]?.url, 'https://www.tianqi.com/beijing/today/');
  assert.ok(hits[0]?.snippet.includes('晴 12℃'));
  assert.equal(hits[1]?.title, '示例 & 结果');
  assert.equal(hits[1]?.url, 'https://example.com/a');
  assert.ok(hits[1]?.snippet.includes('内容'));
});

test('BingSearch 走 cn.bing.com 并缓存同一查询', async () => {
  let calls = 0;
  const fetchImpl = (async (input: string | URL | Request) => {
    calls += 1;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    assert.ok(url.startsWith('https://cn.bing.com/search?q='));
    return new Response(FIXTURE, { status: 200 });
  }) as unknown as typeof fetch;

  const search = new BingSearch({ fetchImpl });
  const first = await search.search('北京天气');
  const second = await search.search('北京天气');
  assert.equal(first.length, 2);
  assert.equal(second.length, 2);
  assert.equal(calls, 1);
});

test('BingSearch 空查询与非 200 返回空', async () => {
  const search = new BingSearch({
    fetchImpl: (async () => new Response('', { status: 429 })) as unknown as typeof fetch,
  });
  assert.deepEqual(await search.search('   '), []);
  assert.deepEqual(await search.search('天气'), []);
});
