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
const CLI_WIRING_ALLOWLIST = new Set(['src/cli/replay.ts', 'src/cli/consolidate.ts']);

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

test('分层：ports 不依赖 app / adapters', async () => {
  const violations: string[] = [];
  for (const file of await filesUnder(join(SRC, 'ports'))) {
    for (const spec of await importsOf(file)) {
      if (spec.includes('/app/') || spec.includes('/adapters/')) {
        violations.push(`${file.slice(process.cwd().length + 1)} -> ${spec}`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('分层：app 不直接 new 适配器（组合根与类型引用除外）', async () => {
  const allow = new Set([
    'src/app/bootstrap.ts',
    'src/app/assemble.ts',
    'src/app/ops.ts',
    'src/app/enrich.ts',
    'src/app/deliver.ts',
  ]);
  const violations: string[] = [];
  for (const file of await filesUnder(join(SRC, 'app'))) {
    const rel = file.slice(process.cwd().length + 1);
    if (allow.has(rel)) continue;
    const source = await readFile(file, 'utf8');
    // 只禁值导入；import type 只是类型引用，不产生对适配器的运行时依赖
    if (/^import\s+(?!type\s)[^\n]*from '\.\.\/adapters\//mu.test(source)) violations.push(rel);
  }
  assert.deepEqual(violations, []);
});

test('分层：app 只有装配根可以碰具体适配器', async () => {
  // 这三个是"接线"的地方，本来就要 new 具体实现：
  //   assemble / bootstrap —— 组装根
  //   ops/context —— 语音面板要调具体引擎的预设接口，抽象它属于过度设计
  const allowed = new Set([
    'src/app/assemble.ts',
    'src/app/bootstrap.ts',
    'src/app/ops/context.ts',
  ]);
  const violations: string[] = [];
  for (const file of await filesUnder(join(SRC, 'app'))) {
    const rel = file.slice(process.cwd().length + 1);
    if (allowed.has(rel)) continue;
    for (const spec of await importsOf(file)) {
      if (spec.includes('/adapters/')) violations.push(`${rel} -> ${spec}`);
    }
  }
  assert.deepEqual(violations, []);
});
