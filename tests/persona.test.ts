import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { composeSystemPrompt, modeFor } from '../src/persona/compose.js';
import { loadPersonaFromDir } from '../src/persona/file-source.js';
import type { Persona } from '../src/persona/types.js';

const persona: Persona = {
  id: 'test',
  name: '这个群友',
  invariants: ['你属于这台机器。'],
  modes: {
    companion: '短句聊天。',
    assistant: '先结论后步骤。',
    visitor: '访客聊天。',
  },
};

test('模式选择：主人私聊进助手模式', () => {
  assert.equal(modeFor('L2', 'private'), 'assistant');
  assert.equal(modeFor('L3', 'private'), 'assistant');
  assert.equal(modeFor('L0', 'group'), 'companion');
  assert.equal(modeFor('L0', 'private'), 'companion');
});

test('prompt 包含人格、模式与记忆', () => {
  const text = composeSystemPrompt({
    persona,
    mode: 'assistant',
    capability: 'L2',
    memories: [{ text: '主人叫嘉豪' }],
  });
  assert.ok(text.includes('这个群友'));
  assert.ok(text.includes('先结论后步骤'));
  assert.ok(text.includes('主人叫嘉豪'));
});

test('记忆超出预算时按顺序截断', () => {
  const text = composeSystemPrompt({
    persona,
    mode: 'companion',
    capability: 'L0',
    memories: [{ text: 'A'.repeat(100) }, { text: 'B'.repeat(100) }],
    budgetChars: 80,
  });
  assert.ok(text.length <= 80 + 20);
  assert.ok(!text.includes('B'.repeat(100)));
});

test('从目录加载人格', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-persona-'));
  await writeFile(
    join(dir, 'persona.json'),
    JSON.stringify({ id: 'x', name: '测试', invariants: ['不变量'], modes: { companion: 'c.md', assistant: 'a.md' } }),
  );
  await writeFile(join(dir, 'c.md'), '陪伴模式');
  await writeFile(join(dir, 'a.md'), '助手模式');

  const loaded = await loadPersonaFromDir(dir);
  assert.equal(loaded.name, '测试');
  assert.equal(loaded.modes.companion, '陪伴模式');
  assert.equal(loaded.modes.assistant, '助手模式');
  assert.deepEqual(loaded.invariants, ['不变量']);
});

test('人格清单缺文件会抛错', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-persona-'));
  await writeFile(
    join(dir, 'persona.json'),
    JSON.stringify({ id: 'x', name: '测试', invariants: [], modes: { companion: 'c.md', assistant: '' } }),
  );
  await writeFile(join(dir, 'c.md'), '陪伴模式');
  await assert.rejects(() => loadPersonaFromDir(dir), /assistant/);
});

test('实际群聊人格包含称呼与言辞分寸（不依赖具体名字）', async () => {
  const loaded = await loadPersonaFromDir('assets/persona');
  assert.ok(loaded.modes.companion.includes('被 @'));
  assert.ok(!loaded.modes.companion.includes('DeepSeek'));
  assert.ok(loaded.modes.companion.includes('不透露'));
});

test('人格里的 {owner} 会替换成配置里的主人 QQ', () => {
  const text = composeSystemPrompt({
    persona: {
      id: 'test',
      name: '这个群友',
      invariants: ['你是这个群友。', '主人是 QQ {owner}。'],
      modes: { companion: '群里', assistant: '私聊', visitor: '访客' },
    },
    mode: 'companion',
    capability: 'L2',
    memories: [],
    ownerId: '1000000009',
  });
  assert.ok(text.includes('主人是 QQ 1000000009。'), text);
  assert.ok(!text.includes('{owner}'), text);
});
