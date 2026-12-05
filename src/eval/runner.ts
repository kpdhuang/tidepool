/**
 * 场景回放器：用 Agent + FakeModel 跑消息，产出每步 Decision 与指标。
 * 不联网、不花钱、不依赖真实聊天记录。
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agent } from '../app/agent.js';
import { ModelRegistry } from '../app/model-registry.js';
import { FakeModel } from '../adapters/model-fake.js';
import { JsonStorage } from '../adapters/storage-json.js';
import { EventStore } from '../app/event-store.js';
import { DeferQueue } from '../app/defer-queue.js';
import { dataPaths } from '../app/paths.js';
import { RelationStore } from '../app/relations.js';
import { confidenceFor, type Decision } from '../app/decision.js';
import { PolicyEngine } from '../policy/engine.js';
import { DEFAULT_POLICY_CONFIG } from '../policy/types.js';
import type { ClockPort } from '../ports/clock.js';
import type { Message, OutgoingMessage } from '../core/types.js';
import type { MessageHandler, TransportPort } from '../ports/transport.js';
import type { EvalMessage, EvalScenario } from './scenarios.js';

/** 可逐步拨动的时钟。 */
class StepClock implements ClockPort {
  t = Date.now();
  now(): Date {
    return new Date(this.t);
  }
}

/** 可逐条投递的假传输（MockTransport 的 pump 不能中途拨表）。 */
class StepTransport implements TransportPort {
  readonly name = 'eval';
  readonly channel = 'mock' as const;
  readonly sent: OutgoingMessage[] = [];
  private handlers: MessageHandler[] = [];
  private started = false;

  async start(): Promise<void> {
    this.started = true;
  }

  async stop(): Promise<void> {
    this.started = false;
  }

  onMessage(handler: MessageHandler): () => void {
    this.handlers.push(handler);
    return () => {
      const index = this.handlers.indexOf(handler);
      if (index >= 0) this.handlers.splice(index, 1);
    };
  }

  async send(message: OutgoingMessage): Promise<void> {
    this.sent.push(message);
  }

  async deliver(message: Message): Promise<void> {
    if (!this.started) await this.start();
    for (const handler of [...this.handlers]) await handler(message);
  }
}

/** 确定性随机：同一个 seed 每次结果一致。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export interface StepResult {
  message: EvalMessage;
  outcome: 'speak' | 'silent' | 'defer';
  reason?: string;
  confidence: number;
  ok: boolean;
  detail?: string;
}

export interface ScenarioResult {
  id: string;
  name: string;
  passed: boolean;
  steps: StepResult[];
  metrics: {
    total: number;
    matched: number;
    falseReply: number;
    falseSilence: number;
    lowConfidenceSilence: number;
  };
}

function toMessage(step: EvalMessage): Message {
  return {
    v: 1,
    id: step.id,
    channel: 'mock',
    chatType: step.chatType,
    chatId: step.chatId,
    senderId: step.senderId,
    text: step.text,
    mentions: step.mentions ?? [],
    at: step.at,
  };
}

export async function runScenario(scenario: EvalScenario): Promise<ScenarioResult> {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-eval-'));
  const clock = new StepClock();
  const transport = new StepTransport();
  const fake = new FakeModel();
  const models = new ModelRegistry({ local: fake, fast: fake, strong: fake }, fake);
  const storage = new JsonStorage(join(dir, 'memory.json'));
  const events = new EventStore(join(dir, 'events.jsonl'));
  const deferQueue = new DeferQueue(join(dir, 'defer.jsonl'));
  const paths = dataPaths(dir);
  const relations = new RelationStore(paths.relations);
  if (scenario.relations !== undefined) {
    await relations.seed(scenario.relations);
  } else {
    // 没显式给关系的场景，默认当成「已经在群里待了一阵」的熟群
    const groups = [...new Set(scenario.messages.filter((item) => item.chatType === 'group').map((item) => item.chatId))];
    await relations.seed(groups.map((chatId) => ({ chatId, familiarity: 0.5 })));
  }
  const random = mulberry32(scenario.seed ?? 42);
  const policy = new PolicyEngine(
    { ...DEFAULT_POLICY_CONFIG, botId: '1000000002', aliases: ['鱼鱼'], ...scenario.config },
    { clock, random },
  );
  const agent = new Agent({
    transport,
    models,
    storage,
    clock,
    identity: { ownerIds: ['1000000001'] },
    policy,
    botId: '1000000002',
    aliases: ['鱼鱼'],
    humanize: scenario.humanize === true,
    random,
    events,
    relations,
    ...(scenario.schedule !== undefined
      ? { schedule: scenario.schedule, deferQueue, paths }
      : {}),
  });

  const observed = new Map<string, { outcome: 'speak' | 'silent' | 'defer'; reason?: string }>();
  await agent.start();
  try {
    for (const step of scenario.messages) {
      clock.t = Date.parse(step.at);
      const before = agent.turns.length + agent.ignored.length;
      await transport.deliver(toMessage(step));
      // 处理是串行异步的：等到这一步真的落定再拨下一格时间
      const deadline = Date.now() + 500;
      while (agent.turns.length + agent.ignored.length === before && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
      const turn = agent.turns.find((item) => item.input.id === step.id);
      const ignored = agent.ignored.find((item) => item.message.id === step.id);
      if (turn !== undefined) observed.set(step.id, { outcome: 'speak' });
      else if (ignored !== undefined) observed.set(step.id, { outcome: 'silent', reason: ignored.decision.reason });
    }
  } finally {
    await agent.stop();
  }
  // defer 不是 turn/ignore：从事件流里读回来，映射到对应私聊步骤
  try {
    const raw = await readFile(join(dir, 'events.jsonl'), 'utf8');
    const deferredChats = raw
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as { type?: string; chatId?: string })
      .filter((event) => event.type === 'defer' && typeof event.chatId === 'string')
      .map((event) => event.chatId as string);
    for (const step of scenario.messages) {
      if (step.expected !== 'defer') continue;
      if (deferredChats.includes(step.chatId)) observed.set(step.id, { outcome: 'defer', reason: 'defer-queued' });
    }
  } catch {
    // 没有 defer 事件也正常
  }
  await rm(dir, { recursive: true, force: true });

  const steps: StepResult[] = scenario.messages.map((step) => {
    const seen = observed.get(step.id);
    if (seen === undefined) {
      return { message: step, outcome: 'silent', confidence: 0, ok: false, detail: '没有产出判断' };
    }
    const confidence = seen.outcome === 'defer' ? 0.9 : seen.outcome === 'silent' ? confidenceFor(seen.reason ?? '') : 0.85;
    const reasonOk = step.reason === undefined || seen.reason === step.reason;
    const ok = seen.outcome === step.expected && reasonOk;
    return {
      message: step,
      outcome: seen.outcome,
      ...(seen.reason !== undefined ? { reason: seen.reason } : {}),
      confidence,
      ok,
      ...(!ok
        ? { detail: `期望 ${step.expected}${step.reason !== undefined ? `(${step.reason})` : ''}，实际 ${seen.outcome}${seen.reason !== undefined ? `(${seen.reason})` : ''}` }
        : {}),
    };
  });

  const metrics = {
    total: steps.length,
    matched: steps.filter((step) => step.ok).length,
    falseReply: steps.filter((step) => step.message.expected === 'silent' && step.outcome === 'speak').length,
    falseSilence: steps.filter((step) => step.message.expected === 'speak' && step.outcome !== 'speak').length,
    lowConfidenceSilence: steps.filter((step) => step.outcome === 'silent' && step.confidence < 0.6).length,
  };
  return { id: scenario.id, name: scenario.name, passed: metrics.matched === metrics.total, steps, metrics };
}

/** 跑全部场景；返回汇总。 */
export async function runScenarios(scenarios: readonly EvalScenario[]): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];
  for (const scenario of scenarios) results.push(await runScenario(scenario));
  return results;
}

/** 便于测试/仪表盘复用的 Decision 视图。 */
export function stepDecision(step: StepResult): Decision {
  return {
    action: step.outcome === 'speak' ? 'speak' : 'ignore',
    reason: step.reason ?? 'speak',
    source: 'policy',
    confidence: step.confidence,
    at: step.message.at,
    chatId: step.message.chatId,
  };
}
