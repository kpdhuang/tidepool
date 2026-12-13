import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readModelProvider, writeModelProvider } from '../src/app/model-provider.js';
import { SwitchableModel } from '../src/app/model-switchable.js';
import type { ModelPort, ModelResult } from '../src/ports/model.js';

const result = (text: string): ModelResult => ({
  text,
  usage: { promptTokens: 1, completionTokens: 1, costCny: 0 },
});

function fake(name: string, text: string): ModelPort & { calls: number } {
  return {
    name,
    calls: 0,
    async complete() {
      this.calls += 1;
      return result(text);
    },
  };
}

test('模型开关：默认主模型，切到 alt 后走备用模型', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-model-'));
  const path = join(dir, 'model-provider.json');
  const primary = fake('primary', 'P');
  const alt = fake('alt', 'A');
  const model = new SwitchableModel({ primary, alt, statePath: path });

  assert.equal(await readModelProvider(path), 'primary');
  assert.equal((await model.complete({ messages: [], budgetTokens: 10, capability: 'L0' })).text, 'P');

  await writeModelProvider(path, 'alt');
  assert.equal((await model.complete({ messages: [], budgetTokens: 10, capability: 'L0' })).text, 'A');
  assert.equal(primary.calls, 1);
  assert.equal(alt.calls, 1);
  await rm(dir, { recursive: true, force: true });
});

test('模型开关：文件坏了就回落到主模型', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-model-bad-'));
  const path = join(dir, 'model-provider.json');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path, 'not json', 'utf8');
  const model = new SwitchableModel({
    primary: fake('primary', 'P'),
    alt: fake('alt', 'A'),
    statePath: path,
  });
  assert.equal((await model.complete({ messages: [], budgetTokens: 10, capability: 'L0' })).text, 'P');
  await rm(dir, { recursive: true, force: true });
});
