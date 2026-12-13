import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bootstrapFromEnv } from '../app/bootstrap.js';
import { newId } from '../core/ids.js';
import type { MemoryRecord } from '../core/types.js';

/**
 * 自学习：把最近主人对话里「长期有用」的偏好/事实提炼成记忆。
 * 只写记忆，不发消息；失败静默退出，不影响主流程。
 */
const { config, models, storage, clock } = await bootstrapFromEnv();
const owner = config.ownerIds[0];
if (owner === undefined) process.exit(0);

let lines: Array<{ at: number; text: string; self?: boolean }> = [];
try {
  lines = JSON.parse(await readFile(join('data', 'recent', `${owner}.json`), 'utf8'));
} catch {
  process.exit(0);
}
const recent = lines.slice(-40);
if (recent.length < 6) {
  console.log('reflect: 对话太少，跳过');
  process.exit(0);
}
const conversation = recent.map((line) => `${line.self === true ? '她' : '主人'}：${line.text}`).join('\n');

const existing = await storage.query({ limit: 100 });
const known = new Set(existing.map((record) => record.text.trim()));

let result;
try {
  result = await models.resolve('fast').complete({
    messages: [
      { role: 'system', content: '只输出 JSON，不要解释。' },
      {
        role: 'user',
        content: [
          '从下面这段聊天里提炼最多 3 条对以后聊天长期有用的事实或偏好（例如作息、口味、在做什么项目、说话习惯）。',
          '只写有明确依据的，不要写寒暄和琐事；每条不超过 40 字。',
        '不要记工具、指令、代码和系统内部实现。',
          '输出格式：{"facts":["...","..."]}',
          '',
          conversation,
        ].join('\n'),
      },
    ],
    budgetTokens: 200,
    capability: 'L2',
  });
} catch (error) {
  // 断网/API 超时不该让 timer 单元变成 failed；下次到点再试。
  console.log(`reflect: 模型不可用，跳过本次（${error instanceof Error ? error.message : String(error)}）`);
  process.exit(0);
}

const match = /\{[\s\S]*\}/.exec(result.text);
if (match === null) process.exit(0);
let facts: unknown[] = [];
try {
  facts = (JSON.parse(match[0]) as { facts?: unknown[] }).facts ?? [];
} catch {
  process.exit(0);
}

const now = clock.now().toISOString();
let added = 0;
for (const fact of facts.slice(0, 3)) {
  if (typeof fact !== 'string') continue;
  const text = fact.trim().slice(0, 80);
  if (text.length < 4 || known.has(text)) continue;
  const record: MemoryRecord = {
    v: 1,
    id: newId('mem'),
    text,
    kind: 'preference',
    tags: ['reflection', 'owner'],
    weight: 0.7,
    source: 'reflect',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  await storage.append(record);
  known.add(text);
  added += 1;
}
console.log(`reflect: 写入 ${added} 条`);
