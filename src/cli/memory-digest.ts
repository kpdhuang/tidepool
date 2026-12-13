import { bootstrapFromEnv } from '../app/bootstrap.js';
import { normalizeFact } from '../app/memory-learn.js';
import type { MemoryRecord } from '../core/types.js';

/**
 * 每日记忆消化：把昨天主人对话里的 episode 提炼成 durable facts，并归档原文。
 * 和 memory-compress 的区别：这里只处理 24h 内、和主人相关的碎片，产出偏好/事实。
 */
const dryRun = process.argv.includes('--dry-run');
const { clock, storage, model } = await bootstrapFromEnv();
const now = clock.now();
const nowIso = now.toISOString();
const since = now.getTime() - 24 * 3_600_000;

const all = await storage.query({ limit: 5000, minWeight: 0 });
const candidates = all
  .filter((record) => record.status === 'active' && record.kind === 'episode')
  .filter((record) => record.tags.includes('owner') || record.tags.includes('private'))
  .filter((record) => Date.parse(record.updatedAt) >= since)
  .filter((record) => record.text.trim().length >= 8)
  .filter((record) => !record.tags.includes('task'))
  .slice(0, 40);

if (candidates.length < 5) {
  console.log(`[memory-digest] 最近 24h 只有 ${candidates.length} 条碎片，跳过`);
  process.exit(0);
}
if (dryRun) {
  console.log(`[dry-run] 候选 ${candidates.length} 条`);
  process.exit(0);
}

const prompt = [
  '从下面的对话碎片里提炼不超过 6 条值得长期记住的事实或偏好。',
  '只写主人明确表达过的：喜好、习惯、关系、正在做的事。一行一条，不超过 50 字。',
  '不要寒暄、不要猜测、不要短命信息。没有值得记的就输出空。',
  '不要记工具、指令、代码、系统内部实现（!命令、mock、token、配置、报错、限额、计费）。',
  '',
  ...candidates.map((record, index) => `${index + 1}. ${record.text.replace(/\s+/g, ' ').slice(0, 200)}`),
].join('\n');

let text = '';
try {
  const result = await model.complete({
    messages: [
      { role: 'system', content: '你是记忆整理器，只输出条目，不要解释。' },
      { role: 'user', content: prompt },
    ],
    budgetTokens: 500,
    capability: 'L2',
  });
  text = result.text;
} catch (error) {
  // 断网/DNS 抖动不该让 timer 单元变成 failed；下次到点再消化。
  console.error('[memory-digest] 模型不可用，跳过本次:', error instanceof Error ? error.message : String(error));
  process.exit(0);
}

const existing = new Set(
  all
    .filter((record) => record.status === 'active' && (record.kind === 'fact' || record.kind === 'preference'))
    .map((record) => normalizeFact(record.text).slice(0, 40)),
);
const lines = text
  .split('\n')
  .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/u, '').trim())
  .filter((line) => line.length >= 4 && line.length <= 100)
  .filter((line) => !/^```/u.test(line))
  // 工具/系统内部实现不进长期记忆，免得她以后没话找话时翻出来讲
  .filter((line) => !/(^|\s)![\p{L}]+|mock|token|谷价|限流|额度|接口|报错|docker|systemd/iu.test(line));

let added = 0;
for (const line of lines) {
  const key = normalizeFact(line).slice(0, 40);
  if (existing.has(key)) continue;
  existing.add(key);
  const record: MemoryRecord = {
    v: 1,
    id: `dig_${Date.now().toString(36)}_${added}`,
    text: line,
    kind: 'fact',
    tags: ['owner', 'private', 'learn', 'digest'],
    weight: 0.75,
    source: 'memory-digest',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await storage.append(record);
  added += 1;
}

for (const record of candidates) {
  await storage.append({ ...record, status: 'archived', updatedAt: nowIso });
}

console.log(`[memory-digest] ${nowIso} 消化 ${candidates.length} 条碎片 -> ${added} 条长期记忆`);
