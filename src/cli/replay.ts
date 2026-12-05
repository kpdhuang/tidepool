import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agent } from '../app/agent.js';
import { ModelRegistry } from '../app/model-registry.js';
import { FakeModel } from '../adapters/model-fake.js';
import { MockTransport } from '../adapters/transport-mock.js';
import { FixedClock } from '../adapters/clock-fixed.js';
import { JsonStorage } from '../adapters/storage-json.js';
import { PolicyEngine } from '../policy/engine.js';
import { DEFAULT_POLICY_CONFIG } from '../policy/types.js';
import type { Message } from '../core/types.js';
import { assertMessage } from '../core/validate.js';

const fixturePath = process.argv[2];
if (fixturePath === undefined) {
  console.error('用法: node dist/src/cli/replay.js <fixture.json>');
  process.exit(1);
}

const raw = JSON.parse(await readFile(fixturePath, 'utf8')) as unknown;
const envelope = raw as { messages?: unknown[] } | unknown[];
const events = Array.isArray(envelope) ? envelope : (envelope.messages ?? []);

const messages: Message[] = [];
for (const event of events) {
  assertMessage(event);
  messages.push(event);
}

const dir = await mkdtemp(join(tmpdir(), 'tidepool-'));
const transport = new MockTransport(messages);
const fake = new FakeModel();
const models = new ModelRegistry({ local: fake, fast: fake, strong: fake }, fake);
const storage = new JsonStorage(join(dir, 'memory.json'));
// 2026-12-01T04:00Z = 12:00 北京时间，峰价时段
const clock = new FixedClock(new Date('2026-12-01T04:00:00.000Z'));

const policy = new PolicyEngine(
  { ...DEFAULT_POLICY_CONFIG, botId: '1000000002', aliases: ['她'] },
  { clock, random: () => 0.99 },
);

const agent = new Agent({
  transport,
  models,
  storage,
  clock,
  identity: { ownerIds: ['1000000001'] },
  policy,
});

await agent.start();
await transport.pump();
await agent.stop();

console.log(`夹具: ${fixturePath}`);
console.log(`消息: ${messages.length}  回复: ${transport.sent.length}  沉默: ${agent.ignored.length}`);
for (const turn of agent.turns) {
  console.log(`\n[${turn.capability}] < ${turn.input.senderId}: ${turn.input.text}`);
  console.log(`        > ${turn.output}`);
}
for (const item of agent.ignored) {
  console.log(`\n[${item.decision.reason}] < ${item.message.senderId}: ${item.message.text}`);
}
const summary = agent.ledger.summary();
console.log(
  `\n花费: ${summary.costCny.toFixed(8)} 元 | token: ${summary.promptTokens}+${summary.completionTokens} | 轮次: ${summary.turns}`,
);
