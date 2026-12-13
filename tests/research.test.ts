import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseQueries, parseResearchFacts } from '../src/app/research.js';
import { htmlToText } from '../src/adapters/web-fetch.js';

test('研究事实：过滤页面介绍、广告和内部机制', () => {
  const facts = parseResearchFacts(
    [
      '新浪科技是新浪网重要频道，24小时滚动报道。',
      '《怪物猎人：荒野》将于 2026 年 2 月推出大型资料片。',
      '- DeepSeek 发布新模型，推理成本下降 30%。',
      '点击关注我们的公众号，第一时间获取资讯。',
      '主人会使用 !body 指令查询状态。',
    ].join('\n'),
    3,
  );
  assert.deepEqual(facts, [
    '《怪物猎人：荒野》将于 2026 年 2 月推出大型资料片。',
    'DeepSeek 发布新模型，推理成本下降 30%。',
  ]);
});

test('研究事实：去重和长度限制', () => {
  const same = '同一条事实，重复出现。';
  assert.deepEqual(parseResearchFacts([same, same].join('\n'), 5), [same]);
  assert.deepEqual(parseResearchFacts('短', 5), []);
  assert.equal(parseResearchFacts('一'.repeat(80), 5).length, 0);
});

test('查询解析：兼容解释文字包裹的 JSON', () => {
  assert.deepEqual(parseQueries('好的：{"queries":["AI 芯片","固态电池"]}'), ['AI 芯片', '固态电池']);
  assert.deepEqual(parseQueries('没有'), []);
  assert.deepEqual(parseQueries('{"queries":[]}'), []);
});

test('网页正文：去脚本/样式/标签并解码实体', () => {
  const html = '<html><head><style>p{color:red}</style></head><body><script>alert(1)</script><p>你好&nbsp;世界 &amp; more</p></body></html>';
  assert.equal(htmlToText(html), '你好 世界 & more');
});

test('相似事实判定：同一件事换个说法也算重复', async () => {
  const { isSimilarFact } = await import('../src/app/research.js');
  assert.equal(isSimilarFact('英伟达将黄仁勋年薪降至1美元，提交10-Q文件。', '英伟达将CEO黄仁勋年薪降至1美元，2028财年前不再发额外奖励。'), true);
  assert.equal(isSimilarFact('怪物猎人新资料片二月上线', '固态电池量产时间表出炉'), false);
});

test('研究事实：模型说「没提炼出东西」时不入库', () => {
  assert.deepEqual(
    parseResearchFacts('无法从材料中提炼出具体可验证的事实（内容为乱码页面介绍，无有效信息）。', 3),
    [],
  );
  assert.deepEqual(parseResearchFacts('没有具体信息，不建议记录。', 3), []);
});
