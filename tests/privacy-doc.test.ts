import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('隐私规则文件存在且包含发布前必读与事件处理', async () => {
  const text = await readFile('PRIVACY.md', 'utf8');
  assert.match(text, /发布前必读/);
  assert.match(text, /每次 `git push`/);
  assert.match(text, /检查清单/);
  assert.match(text, /发现泄露怎么办/);
  assert.match(text, /AI 代理必须遵守/);
  assert.match(text, /npm run privacy:check/);
});

test('隐私闸门与 pre-push 钩子存在', async () => {
  const hook = await readFile('.githooks/pre-push', 'utf8');
  assert.match(hook, /privacy-check\.sh --push/);
  const script = await readFile('scripts/privacy-check.sh', 'utf8');
  assert.match(script, /PRIVACY_BLACKLIST/);
  assert.match(script, /privacy\.blacklist|\.privacy-blacklist/);
});
