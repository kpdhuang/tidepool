import { bootstrapFromEnv } from '../app/bootstrap.js';
import type { MemoryRecord } from '../core/types.js';

/**
 * 总记忆压缩：把零散的 fact/episode 压成更短的结论，归档原文。
 * 每天跑一次，限制批次数，避免一次把预算吃掉。
 */
const BATCH_SIZE = 16;
const MAX_BATCHES = 6;
const MAX_LINES = 8;
const dryRun = process.argv.includes('--dry-run');

const { clock, storage, model } = await bootstrapFromEnv();
const nowIso = clock.now().toISOString();

const all = await storage.query({ limit: 5000, minWeight: 0 });
const existing = new Set(all.map((record) => record.text.replace(/\s+/g, '').slice(0, 40)));

const candidates = all
  .filter((record) => record.status === 'active')
  .filter((record) => record.kind === 'fact' || record.kind === 'episode')
  .filter((record) => !record.tags.includes('task'))
  .filter((record) => !record.tags.includes('compressed'))
  .filter((record) => record.weight < 0.85)
  .sort((a, b) => b.text.length - a.text.length);

const batches: MemoryRecord[][] = [];
for (let index = 0; index < candidates.length && batches.length < MAX_BATCHES; index += BATCH_SIZE) {
  const batch = candidates.slice(index, index + BATCH_SIZE).filter((record) => record.text.length >= 30);
  if (batch.length >= 4) batches.push(batch);
}

if (batches.length === 0) {
  console.log('[memory-compress] 没有需要压缩的长记忆');
  process.exit(0);
}

let archived = 0;
let added = 0;
for (const batch of batches) {
  const prompt = [
    '把下面的记忆压缩成不超过 8 条短事实，每条不超过 60 字，一行一条，只输出内容本身。',
    '要求：保留人物、偏好、时间、结论；合并重复；删掉寒暄、广告、无信息量的话。',
    '工具指令、代码、系统内部实现（!命令、mock、token、配置、报错、限额）一律不要保留。',
    '',
    ...batch.map((record, index) => `${index + 1}. [${record.kind}] ${record.text.replace(/\s+/g, ' ').slice(0, 300)}`),
  ].join('\n');

  let text: string;
  try {
    const result = await model.complete({
      messages: [
        { role: 'system', content: '你是记忆压缩器，只输出压缩后的条目，不要解释。' },
        { role: 'user', content: prompt },
      ],
      budgetTokens: 600,
      capability: 'L2',
    });
    text = result.text;
  } catch (error) {
    console.error('[memory-compress] 模型调用失败，跳过这批:', error);
    continue;
  }

  const lines = text
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '').trim())
    .filter((line) => line.length >= 4 && line.length <= 120)
    .filter((line) => !/^```/.test(line))
    .slice(0, MAX_LINES);

  const fresh = lines.filter((line) => {
    const key = line.replace(/\s+/g, '').slice(0, 40);
    if (existing.has(key)) return false;
    existing.add(key);
    return true;
  });
  if (fresh.length === 0) continue;

  if (dryRun) {
    console.log(`[dry-run] 压缩 ${batch.length} 条 -> ${fresh.length} 条：`, fresh.slice(0, 3));
    continue;
  }

  for (const record of batch) {
    await storage.append({ ...record, status: 'archived', updatedAt: nowIso });
    archived += 1;
  }
  for (const [index, line] of fresh.entries()) {
    const compressed: MemoryRecord = {
      v: 1,
      id: `cmp_${Date.now().toString(36)}_${index}`,
      text: line,
      kind: 'fact',
      tags: ['compressed'],
      weight: 0.55,
      source: 'memory-compress',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await storage.append(compressed);
    added += 1;
  }
}

console.log(`[memory-compress] ${nowIso} 压缩 ${archived} 条 -> ${added} 条短事实`);
