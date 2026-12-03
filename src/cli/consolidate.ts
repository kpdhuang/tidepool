import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { JsonStorage } from '../adapters/storage-json.js';
import { pruneGroupMemories } from '../app/group-prune.js';
import { AuditLog } from '../autonomy/audit.js';
import { bootstrap } from '../app/bootstrap.js';
import { loadConfig } from '../config.js';
import type { MemoryRecord } from '../core/types.js';
import { buildConsolidationPrompt, dedupeFacts, parseConsolidated, selectEpisodes } from '../memory/consolidate.js';

interface State {
  v: 1;
  processed: string[];
  lastRunAt?: string;
}

const STATE = 'data/consolidation-state.json';
const dryRun = process.argv.includes('--dry-run');
const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');

async function loadState(): Promise<State> {
  try {
    const doc = JSON.parse(await readFile(STATE, 'utf8')) as Partial<State>;
    return { v: 1, processed: Array.isArray(doc.processed) ? doc.processed : [], lastRunAt: doc.lastRunAt };
  } catch {
    return { v: 1, processed: [] };
  }
}

async function saveState(state: State): Promise<void> {
  await mkdir(dirname(STATE), { recursive: true });
  const tmp = `${STATE}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  await chmod(tmp, 0o600).catch(() => undefined);
  await rename(tmp, STATE);
  await chmod(STATE, 0o600).catch(() => undefined);
}

const { storage, model, events: eventStore } = await bootstrap(config);
const existing = await storage.query({ limit: 10_000, minWeight: 0 });

// 顺带瘦身：记忆只增不减会把检索拖死
if (storage.prune !== undefined) {
  const removed = await storage.prune({ maxRecords: 3000, minWeight: 0.05 });
  if (removed > 0) console.log(`裁剪记忆 ${removed} 条（上限 3000）`);
}

// 每个群的记忆文件也瘦身，避免 1243 人群把文件撑爆
const groupRemoved = await pruneGroupMemories(
  config.paths.groupMemory,
  { maxRecords: 800, minWeight: 0.1 },
  (file) => new JsonStorage(file),
);
if (groupRemoved > 0) console.log(`裁剪群记忆 ${groupRemoved} 条`);
const state = await loadState();
const episodes = selectEpisodes(existing, state.processed);
if (episodes.length === 0) {
  console.log('没有待合并的记忆');
  process.exit(0);
}

const result = await model.complete({
  messages: [
    { role: 'system', content: '你是记忆整理器，只输出 JSON。' },
    { role: 'user', content: buildConsolidationPrompt(episodes) },
  ],
  budgetTokens: 500,
  capability: 'L2',
});

const facts = dedupeFacts(parseConsolidated(result.text), existing);
if (dryRun) {
  console.log(JSON.stringify({ episodes: episodes.length, facts, cost: result.usage.costCny }, null, 2));
  process.exit(0);
}
if (facts.length === 0) {
  console.log('模型没有给出可用事实，下次再试');
  process.exit(0);
}

const now = new Date().toISOString();
for (const fact of facts) {
  const record: MemoryRecord = {
    v: 1,
    id: `mem_fact_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    text: fact.text,
    kind: fact.kind,
    tags: ['consolidated'],
    weight: 0.7,
    source: 'consolidation',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  await storage.append(record);
}

state.processed = [...state.processed, ...episodes.map((episode) => episode.id)].slice(-1000);
state.lastRunAt = now;
await saveState(state);

await eventStore.append({
  type: 'turn',
  chatId: config.ownerIds[0] ?? '',
  capability: 'L2',
  tier: 'fast',
  reason: 'consolidate',
  costCny: result.usage.costCny,
  promptTokens: result.usage.promptTokens,
  completionTokens: result.usage.completionTokens,
});

await new AuditLog('data/audit.jsonl').append({
  actor: 'fish',
  tool: 'consolidate',
  args: { episodes: episodes.length, facts: facts.length },
  decision: 'allow',
  reason: 'memory-consolidated',
  ok: true,
});

console.log(`合并 ${episodes.length} 条 episode，新增 ${facts.length} 条事实/偏好`);
