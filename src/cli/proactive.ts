import { readFile, writeFile } from 'node:fs/promises';
import type { AgentEvent } from '../app/event-store.js';
import { bootstrapFromEnv } from '../app/bootstrap.js';
import { describeMemory } from '../app/memory-attribution.js';
import {
  buildInitiativePrompt,
  checkGate,
  pickInitiative,
  pickProactiveMemory,
  type InitiativeCandidate,
} from '../app/initiative.js';
import { dayKey } from '../core/time.js';
import { probeQq, sendPrivate } from './qq-send.js';

/**
 * 主动性引擎（每 30 分钟由 timer 触发一次）：
 * 收集候选（静默 / 记忆 / 没答的问题）→ 过闸门 → 挑一个 → 生成一句话 → 私聊发送。
 * 闸门和打分都在 app/initiative.ts，这里只做取数和副作用。
 */
const configPath = process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json';
const { config, clock, policy, model, events: eventStore, storage, recentStore, governor, intents: intentStore } =
  await bootstrapFromEnv(configPath);
const now = clock.now();
const owner = config.ownerIds[0];

function exit(message: string): never {
  console.log(message);
  process.exit(0);
}

if (owner === undefined) exit('未配置 ownerIds');

// 1. 读事件：预算、今天主动过几次、上次主动、主人最后说话时间
let events: AgentEvent[] = [];
try {
  const raw = await readFile(config.eventsPath, 'utf8');
  events = raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as AgentEvent);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const today = dayKey(now);
const todayEvents = events.filter((event) => dayKey(new Date(event.at)) === today);
const spentToday = todayEvents.reduce((sum, event) => sum + (event.costCny ?? 0), 0);
const initiatives = todayEvents.filter(
  (event) => event.type === 'proactive' && (event.reason ?? '').startsWith('initiative:'),
);
const lastInitiatedAt = events
  .filter((event) => event.type === 'proactive')
  .map((event) => Date.parse(event.at))
  .filter((ts) => !Number.isNaN(ts))
  .sort((a, b) => b - a)[0];
const lastOwnerMessageAt = todayEvents
  .concat(events.filter((event) => dayKey(new Date(event.at)) !== today))
  .filter((event) => (event.type === 'turn' || event.type === 'ignore') && event.chatId === owner)
  .map((event) => Date.parse(event.at))
  .filter((ts) => !Number.isNaN(ts))
  .sort((a, b) => b - a)[0];

// 2. 闸门
const activity = policy.activityAt(now);
const gate = checkGate({
  now,
  config: config.initiative,
  quiet: activity.level === 'quiet',
  initiatedToday: initiatives.length,
  ...(lastInitiatedAt !== undefined ? { lastInitiatedAt } : {}),
  spentTodayCny: spentToday,
  initiativeSpentCny: initiatives.reduce((sum, event) => sum + (event.costCny ?? 0), 0),
  dailyCostCny: config.policy.dailyCostCny,
  ...(lastOwnerMessageAt !== undefined ? { lastOwnerMessageAt } : {}),
});
if (!gate.ok) exit(`不主动：${gate.reason}`);

// 3. 候选
const candidates: InitiativeCandidate[] = [];

if (lastOwnerMessageAt !== undefined) {
  const hours = (now.getTime() - lastOwnerMessageAt) / 3_600_000;
  if (hours >= config.initiative.silenceHours) {
    candidates.push({
      source: 'silence',
      material: `${hours.toFixed(1)} 小时`,
      weight: Math.min(0.9, 0.3 + hours / 24),
    });
  }
}

const records = await storage.query({ limit: 10_000, minWeight: 0 });
// 最近主动讲过的记忆先别再讲，否则几天下来翻来覆去还是那几件旧事
const usedPath = 'data/proactive-used.json';
let usedMemories: Record<string, number> = {};
try {
  const doc = JSON.parse(await readFile(usedPath, 'utf8')) as { used?: Record<string, number> };
  usedMemories = doc.used ?? {};
} catch {
  usedMemories = {};
}
const used = new Map(Object.entries(usedMemories));
const memory = pickProactiveMemory(records, {
  now,
  minWeight: config.proactive?.minWeight ?? 0.5,
  used,
});
if (memory !== undefined) {
  candidates.push({ source: 'memory', material: describeMemory(memory).slice(0, 120), weight: 0.55 });
}

// 上次她问过但主人没回的问题（2 小时以前的，避免刚问就追）
const recent = await recentStore.load(owner, now.getTime());
const lastAsked = [...recent].reverse().find(
  (line) =>
    line.self === true &&
    /[?？]\s*$/.test(line.text) &&
    now.getTime() - line.at > 2 * 3_600_000,
);
if (lastAsked !== undefined) {
  candidates.push({ source: 'unfinished', material: lastAsked.text.slice(0, 80), weight: 0.7 });
}

await intentStore.expire(now);
const dueIntents = await intentStore.pending(now);
const dueIntent = dueIntents[0];
if (dueIntent !== undefined) {
  candidates.push({ source: 'intent', material: dueIntent.text, weight: 0.85 });
}

const chosen = pickInitiative(candidates);
if (chosen === null) exit('没有值得主动说的候选');

// 4. 生成
const prompt = buildInitiativePrompt(chosen);
if (!(await probeQq(config.transport))) {
  console.log('QQ 桥不在线，跳过本次主动消息（不花模型钱）');
  process.exit(0);
}

const result = await model.complete({
  messages: [
    { role: 'system', content: prompt.system },
    { role: 'user', content: prompt.user },
  ],
  budgetTokens: 120,
  capability: 'L2',
});
const text = result.text.trim().slice(0, 120);
if (text.length === 0) exit('模型没有给出内容');

// 5. 发送 + 记账 + 记进短期上下文
if (!(await governor.gate('private', owner, text))) {
  exit('发送治理拦下（限速/重复/风控暂停）');
}
const code = await sendPrivate(config.transport, owner, text);
console.log(`已发送: retcode=${code} source=${chosen.source} text=${text}`);
if (code !== 0) { console.error('QQ 桥不在线，本次不发了'); process.exit(0); }

await eventStore.append({
  type: 'proactive',
  chatId: owner,
  capability: 'L2',
  reason: `initiative:${chosen.source}`,
  costCny: result.usage.costCny,
  promptTokens: result.usage.promptTokens,
  completionTokens: result.usage.completionTokens,
});
await governor.record('private', owner, text);
if (chosen.source === 'memory' && memory !== undefined) {
  usedMemories[memory.id] = Date.now();
  await writeFile(usedPath, JSON.stringify({ v: 1, used: usedMemories }, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  }).catch(() => undefined);
}
if (chosen.source === 'intent' && dueIntent !== undefined) {
  await intentStore.mark(dueIntent.id, 'done');
}
