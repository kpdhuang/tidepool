import assert from 'node:assert/strict';
import { test } from 'node:test';
import { humanizeReply, shortenReply } from '../src/app/reply-style.js';

test('去掉 Markdown 和清单腔', () => {
  assert.equal(humanizeReply('**好**的，- 第一\n- 第二'), '好的，第一\n第二');
  assert.equal(humanizeReply('### 标题\n正文'), '标题\n正文');
});

test('去掉 AI 套话和结尾标点', () => {
  assert.equal(humanizeReply('首先，这个问题……其次，你可以试试。'), '这个问题……你可以试试');
  assert.equal(humanizeReply('希望这能帮到你'), '');
});

test('代码和链接原样保留', () => {
  const code = '看这个：\n```js\nconst a = 1;\n```';
  assert.equal(humanizeReply(code), code);
  const link = 'https://example.com 这个';
  assert.equal(humanizeReply(link), link);
});

test('过长时在句号处截断', () => {
  const long = '第一句话。第二句话。' + '很长的内容'.repeat(20);
  const out = shortenReply(long, 30);
  assert.ok(out.length <= 30 + 4);
});
