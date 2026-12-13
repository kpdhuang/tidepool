import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { buildConfig, type RawConfig, type TidepoolConfig } from '../src/config.js';
import type { AgentEvent } from '../src/app/event-store.js';
import { explainReason } from '../src/app/decision-text.js';
import { REASON_CODES } from '../src/core/reasons.js';

/**
 * 契约冻结（v0.7 起）：
 * - 下面三张 `satisfies Record<keyof T, true>` 是编译期闸门：
 *   给类型新增字段、删除字段或改名，tsc 都会失败，必须先在这里登记。
 * - 运行期只检查「只增不减」：老原因码必须一直可解释，示例配置不能出现未知顶层键。
 * 改动流程见 contracts/CONTRACT.md。
 */

const CONFIG_KEYS = {
  ownerIds: true,
  adminIds: true,
  transport: true,
  model: true,
  storagePath: true,
  eventsPath: true,
  paths: true,
  personaDir: true,
  personaName: true,
  memoryLimit: true,
  budgetChars: true,
  context: true,
  proactive: true,
  initiative: true,
  schedule: true,
  presence: true,
  channels: true,
  vision: true,
  asr: true,
  bilibridge: true,
  net: true,
  stickers: true,
  speaker: true,
  policy: true,
  routing: true,
  governor: true,
} satisfies Record<keyof TidepoolConfig, true>;

const MODEL_KEYS = {
  baseUrl: true,
  model: true,
  apiKey: true,
  pricePerMillion: true,
  params: true,
  alt: true,
  strong: true,
} satisfies Record<keyof TidepoolConfig['model'], true>;

const EVENT_KEYS = {
  v: true,
  at: true,
  requestId: true,
  type: true,
  chatId: true,
  capability: true,
  tier: true,
  reason: true,
  costCny: true,
  promptTokens: true,
  completionTokens: true,
  action: true,
  source: true,
  confidence: true,
  expiresAt: true,
  needLevel: true,
  model: true,
  fallback: true,
  cachedPromptTokens: true,
  activity: true,
  priceLabel: true,
  multiplier: true,
} satisfies Record<keyof AgentEvent, true>;

/** v0.6 已产出的原因码，只能新增，不能消失。 */
const FROZEN_REASON_CODES = [
  'owner-command',
  'owner-question',
  'owner-chat',
  'owner-followup',
  'owner-group-casual',
  'group-called',
  'topic-follow',
  'topic-follow-miss',
  'casual-miss',
  'peak-mention-only',
  'quiet-hours',
  'budget-exhausted',
  'rate-limited',
  'argument-avoid',
  'unfamiliar-group',
  'boundary-topic',
  'stranger-silent',
  'group-not-allowed',
  'command-not-owner',
  'owner-autonomy',
  'ops',
  'offpeak-casual',
  'offline-hours',
  'work-hours',
  'risk-paused',
  'defer-queued',
  'missed',
  'away',
  'waking',
  'topic-closed',
  'stranger-blocked',
  'conservative-silent',
  'proactive',
  'curiosity',
  'consolidate',
  'paused',
  'duplicate',
  'daily-cap',
  'image-cap',
  'link-cap',
  'chat-hourly',
  'burst-cap',
  'per-minute',
  'chat-gap',
  'min-gap',
  'send-failed',
  'superseded',
  'teleop-lease',
  'needs-confirmation',
  'battery-low',
  'bad-params',
  'offline',
  'hourly-limit',
  'daily-limit',
  'duration-too-long',
  'no-wait-realtime',
] as const;

test('配置契约：示例配置不能出现未登记的顶层键', async () => {
  const raw = JSON.parse(await readFile('config/tidepool.example.json', 'utf8')) as Record<string, unknown>;
  const known = new Set(Object.keys(CONFIG_KEYS));
  const unknown = Object.keys(raw).filter((key) => !known.has(key));
  assert.deepEqual(unknown, [], `未登记的配置键：${unknown.join(', ')}`);
});

test('配置契约：解析后的配置不会冒出未登记的键', () => {
  const raw = JSON.parse(
    '{"ownerIds":[],"transport":{"url":"ws://127.0.0.1:3001"},"model":{"baseUrl":"https://api.deepseek.com","model":"deepseek-chat","apiKey":""},"routing":{"strongDailyLimit":0}}',
  ) as RawConfig;
  const config = buildConfig(raw);
  const unknown = Object.keys(config).filter((key) => !(key in CONFIG_KEYS));
  assert.deepEqual(unknown, [], `未登记的顶层键：${unknown.join(', ')}`);
  const unknownModel = Object.keys(config.model).filter((key) => !(key in MODEL_KEYS));
  assert.deepEqual(unknownModel, [], `未登记的 model 键：${unknownModel.join(', ')}`);
  assert.equal(config.routing?.strongDailyLimit, 0);
});

test('事件契约：v0.6 产出的原因码仍可解释', () => {
  for (const code of FROZEN_REASON_CODES) {
    assert.ok((REASON_CODES as readonly string[]).includes(code), `原因码被删除：${code}`);
    const text = explainReason(code);
    assert.ok(text.label.length > 0, `${code} 缺标签`);
    assert.ok(text.why.length > 0, `${code} 缺解释`);
  }
});

test('事件契约：旧事件只有必填字段也能解析', async () => {
  const line = JSON.stringify({ v: 1, at: '2026-12-01T00:00:00.000Z', type: 'turn', chatId: '1000000001' });
  const event = JSON.parse(line) as AgentEvent;
  assert.equal(event.v, 1);
  assert.equal(event.requestId, undefined);
});
