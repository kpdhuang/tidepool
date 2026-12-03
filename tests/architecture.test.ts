import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

const SRC = join(process.cwd(), 'src');

async function filesUnder(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await filesUnder(full)));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

/** 只算运行时依赖：`import type` 编译后会消失，不构成模块耦合。 */
async function importsOf(file: string): Promise<string[]> {
  const source = await readFile(file, 'utf8');
  const specs: string[] = [];
  for (const match of source.matchAll(/import\s+(type\s+)?[^;]*?from\s+'([^']+)'/g)) {
    if (match[1] !== undefined) continue;
    const spec = match[2];
    if (spec !== undefined) specs.push(spec);
  }
  return specs;
}

/** 这些文件是已知例外，改动它们要单独说明理由。 */
const CORE_IO_ALLOWLIST = new Set(['src/core/ids.ts', 'src/core/file-lock.ts']);
const CLI_WIRING_ALLOWLIST = new Set(['src/cli/replay.ts']);

test('分层：adapters 不反向依赖 app', async () => {
  const violations: string[] = [];
  for (const file of await filesUnder(join(SRC, 'adapters'))) {
    for (const spec of await importsOf(file)) {
      if (spec.includes('/app/') || spec.startsWith('../app/')) {
        violations.push(`${file} -> ${spec}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('分层：core 只放纯领域，IO 仅在白名单里', async () => {
  const violations: string[] = [];
  for (const file of await filesUnder(join(SRC, 'core'))) {
    const rel = file.slice(process.cwd().length + 1);
    if (CORE_IO_ALLOWLIST.has(rel)) continue;
    for (const spec of await importsOf(file)) {
      if (spec.startsWith('node:')) violations.push(`${rel} -> ${spec}`);
    }
  }
  assert.deepEqual(violations, []);
});

test('装配：CLI 不直接 new 适配器，统一走 bootstrap', async () => {
  const forbidden = ['adapters/model-openai.js', 'adapters/storage-json.js', 'policy/engine.js', 'app/event-store.js'];
  const violations: string[] = [];
  for (const file of await filesUnder(join(SRC, 'cli'))) {
    const rel = file.slice(process.cwd().length + 1);
    if (CLI_WIRING_ALLOWLIST.has(rel)) continue;
    for (const spec of await importsOf(file)) {
      if (forbidden.some((bad) => spec.endsWith(bad))) violations.push(`${rel} -> ${spec}`);
    }
  }
  assert.deepEqual(violations, []);
});

test('NapCat token 只有一处拼接逻辑', async () => {
  const hits: string[] = [];
  for (const file of await filesUnder(SRC)) {
    const source = await readFile(file, 'utf8');
    if (source.includes('access_token=')) hits.push(file.slice(process.cwd().length + 1));
  }
  assert.deepEqual(hits, ['src/adapters/onebot/endpoint.ts']);
});
