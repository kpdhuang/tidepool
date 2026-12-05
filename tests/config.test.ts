import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildConfig, redactConfig, validateConfig } from '../src/config.js';

const base = () => ({
  ownerIds: ['1001'],
  transport: { url: 'ws://127.0.0.1:3001', accessToken: 'tok' },
  model: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'sk-test' },
  policy: { botId: '2002', aliases: ['她'], allowedGroups: ['3003'], dailyCostCny: 1 },
});

test('默认值补齐，环境变量优先于 JSON', () => {
  const config = buildConfig(base(), {});
  assert.equal(config.adminIds.length, 0);
  assert.equal(config.eventsPath, 'data/events.jsonl');
  assert.equal(config.paths.glossary, 'data/glossary.json');
  assert.equal(config.context.recentLimit, 32);
  assert.equal(config.policy.aliases[0], '她');

  const overridden = buildConfig(base(), {
    TIDEPOOL_OWNER_IDS: '9001,9002',
    TIDEPOOL_ADMIN_IDS: '8001',
    TIDEPOOL_ALLOWED_GROUPS: '5555',
    TIDEPOOL_MODEL: 'deepseek-reasoner',
    TIDEPOOL_QQ_TOKEN: 'new-token',
    TIDEPOOL_DATA_DIR: '/tmp/tp',
    TIDEPOOL_DAILY_BUDGET: '0.5',
  });
  assert.deepEqual(overridden.ownerIds, ['9001', '9002']);
  assert.deepEqual(overridden.adminIds, ['8001']);
  assert.deepEqual(overridden.policy.allowedGroups, ['5555']);
  assert.equal(overridden.model.model, 'deepseek-reasoner');
  assert.equal(overridden.transport.accessToken, 'new-token');
  assert.equal(overridden.storagePath, '/tmp/tp/memory.json');
  assert.equal(overridden.paths.inbox, '/tmp/tp/dev-inbox.jsonl');
  assert.equal(overridden.policy.dailyCostCny, 0.5);
});

test('校验：缺主人/缺 key/协议错是 error', () => {
  const noOwner = validateConfig(buildConfig({ ...base(), ownerIds: [] }, {}));
  assert.ok(noOwner.some((i) => i.level === 'error' && i.field === 'ownerIds'));

  const noKey = validateConfig(buildConfig({ ...base(), model: { ...base().model, apiKey: '' } }, {}));
  assert.ok(noKey.some((i) => i.level === 'error' && i.field === 'model.apiKey'));

  const badUrl = validateConfig(buildConfig({ ...base(), transport: { url: 'http://x' } }, {}));
  assert.ok(badUrl.some((i) => i.level === 'error' && i.field === 'transport.url'));
});

test('校验：没配群、缺 botId 是 warn，不是 error', () => {
  const issues = validateConfig(
    buildConfig({ ...base(), policy: { ...base().policy, allowedGroups: [], botId: '', aliases: [] } }, {}),
  );
  assert.equal(issues.filter((i) => i.level === 'error').length, 0);
  assert.ok(issues.some((i) => i.level === 'warn' && i.field === 'policy.allowedGroups'));
  assert.ok(issues.some((i) => i.level === 'warn' && i.field === 'policy.botId'));
});

test('远程 NapCat 不带 token 会拒绝启动', () => {
  const issues = validateConfig(
    buildConfig({ ...base(), transport: { url: 'ws://10.0.0.5:3001' } }, {}),
  );
  assert.ok(issues.some((i) => i.level === 'error' && i.field === 'transport.accessToken'));
});

test('redact 不会泄露密钥', () => {
  const redacted = redactConfig(buildConfig(base(), {}));
  const text = JSON.stringify(redacted);
  assert.ok(!text.includes('sk-test'));
  assert.ok(!text.includes('new-token'));
  assert.ok(text.includes('sk-t…test') || text.includes('…'));
});
