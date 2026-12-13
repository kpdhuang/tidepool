import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('项目定位仍围绕「群友的分寸感」', async () => {
  const readme = await readFile('README.md', 'utf8');
  assert.match(readme, /给 AI 一个群友的分寸感/);
  assert.match(readme, /该不该说/);
  assert.match(readme, /docs\/DECISION\.md/);
  assert.match(readme, /实验性/);

  const pkg = JSON.parse(await readFile('package.json', 'utf8')) as { description?: string };
  assert.match(pkg.description ?? '', /groupmate with social tact/i);
});

test('判断模型文档存在且覆盖核心约定', async () => {
  const text = await readFile('docs/DECISION.md', 'utf8');
  for (const heading of ['Decision 长什么样', '可解释性约定', '怎么加一个原因', '还没做到的']) {
    assert.ok(text.includes(heading), `DECISION.md 缺 ${heading}`);
  }
  assert.match(text, /ignore \/ defer \/ leave/);
});

test('版本叙事：当前版本已发布，v1.0.0 是稳定承诺', async () => {
  const pkg = JSON.parse(await readFile('package.json', 'utf8')) as { version: string };
  const version = `v${pkg.version}`.replace(/\./g, '\\.');
  const readme = await readFile('README.md', 'utf8');
  const status = await readFile('STATUS.md', 'utf8');
  const roadmap = await readFile('docs/ROADMAP-v1.md', 'utf8');
  assert.match(readme, new RegExp(version));
  assert.match(readme, /v1\.0\.0/);
  assert.match(status, new RegExp(`${version} 已发布`));
  assert.doesNotMatch(status, /未发布改动/);
  // v0.5.0 是判断层首版，路线图保留这段历史
  assert.match(roadmap, /v0\.5\.0/);
  assert.match(roadmap, /v1\.0\.0/);
  assert.match(roadmap, /稳定承诺/);
});
