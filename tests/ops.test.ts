import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpsHandler, type ExecFn } from '../src/app/ops.js';

function fakeExec(calls: string[][], replies: Record<string, string> = {}): ExecFn {
  return async (file, args) => {
    calls.push([file, ...args]);
    const key = [file, ...args].join(' ');
    return { stdout: replies[key] ?? `${key}: ok\n`, stderr: '' };
  };
}

test('!status 汇总服务状态', async () => {
  const calls: string[][] = [];
  const ops = new OpsHandler(fakeExec(calls, { 'systemctl is-active dsh-web': 'active\n' }));
  const result = await ops.handle('!status');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('dsh-web: active'));
  assert.ok(result.text.includes('napcat'));
  assert.ok(calls.some((c) => c.join(' ').includes('docker ps')));
});

test('!restart 只允许白名单服务', async () => {
  const calls: string[][] = [];
  const ops = new OpsHandler(fakeExec(calls));
  const ok = await ops.handle('!restart tidepool');
  assert.equal(ok.ok, true);
  assert.ok(calls.some((c) => c.join(' ') === 'sudo -n systemctl restart tidepool'));

  const bad = await ops.handle('!restart sshd');
  assert.equal(bad.ok, false);
  assert.ok(!calls.some((c) => c.join(' ').includes('sshd')));
});

test('!logs 限制行数并截断输出', async () => {
  const calls: string[][] = [];
  const long = 'x'.repeat(5000);
  const ops = new OpsHandler(fakeExec(calls, { 'sudo -n journalctl -u dsh-web -n 5 --no-pager': long }));
  const result = await ops.handle('!logs dsh-web 5');
  assert.equal(result.ok, true);
  assert.ok(result.text.length <= 3000);
});

test('未知指令给出帮助', async () => {
  const ops = new OpsHandler(fakeExec([]));
  const result = await ops.handle('!rm');
  assert.equal(result.ok, false);
  assert.ok(result.text.includes('!status'));
});

test('全角感叹号也能识别为指令', async () => {
  const calls: string[][] = [];
  const ops = new OpsHandler(fakeExec(calls));
  const result = await ops.handle('！status');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('服务状态'));
});

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StoragePort } from '../src/ports/storage.js';
import type { MemoryRecord } from '../src/core/types.js';

function fakeStorage(records: MemoryRecord[]): StoragePort {
  return {
    name: 'fake',
    async append() {},
    async query() {
      return records;
    },
    async get() {
      return null;
    },
  };
}

function memory(text: string, weight = 0.6): MemoryRecord {
  return {
    v: 1,
    id: `m_${text}`,
    text,
    kind: 'episode',
    tags: [],
    weight,
    source: 'test',
    status: 'active',
    createdAt: '2026-11-21T00:00:00.000Z',
    updatedAt: '2026-11-21T00:00:00.000Z',
  };
}

test('!net 解析 SSID、IP 与外网', async () => {
  const ops = new OpsHandler(async (file, args) => {
    const key = [file, ...args].join(' ');
    if (key.startsWith('sudo -n wpa_cli')) return { stdout: 'ssid=家里WiFi\nip_address=10.0.0.9\n', stderr: '' };
    if (key.startsWith('ip ')) return { stdout: 'wlp1s0 UP 10.0.0.9/24\n', stderr: '' };
    return { stdout: '204\n', stderr: '' };
  });
  const result = await ops.handle('!net');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('家里WiFi'));
  assert.ok(result.text.includes('10.0.0.9'));
  assert.ok(result.text.includes('204'));
});

test('!report 汇总今日事件与记忆数', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-report-'));
  const events = join(dir, 'events.jsonl');
  await writeFile(
    events,
    [
      JSON.stringify({ v: 1, at: '2026-12-01T05:00:00.000Z', type: 'turn', chatId: 'c', capability: 'L2', tier: 'fast', costCny: 0.01, promptTokens: 10, completionTokens: 5 }),
      JSON.stringify({ v: 1, at: '2026-12-01T05:01:00.000Z', type: 'ignore', chatId: 'c', reason: 'quiet-hours' }),
    ].join('\n') + '\n',
  );
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    storage: fakeStorage([memory('a'), memory('b')]),
    eventsPath: events,
    dailyCostCny: 200,
    clock: { now: () => new Date('2026-12-01T06:00:00.000Z') },
  });
  const result = await ops.handle('!report');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('轮次：1'));
  assert.ok(result.text.includes('记忆：2'));
  assert.ok(result.text.includes('沉默：1'));
  assert.ok(result.text.includes('0.010000'));
});

test('!memory 按关键词检索', async () => {
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    storage: fakeStorage([memory('我喜欢喝美式', 0.7), memory('读书是阶梯', 0.5)]),
  });
  const result = await ops.handle('!memory 美式');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('美式'));
  assert.ok(!result.text.includes('读书'));
});

test('!remember 写入一条 fact 记忆', async () => {
  let appended: MemoryRecord | undefined;
  const storage: StoragePort = {
    name: 'fake',
    async append(record) {
      appended = record;
    },
    async query() {
      return [];
    },
    async get() {
      return null;
    },
  };
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    storage,
    clock: { now: () => new Date('2026-12-01T06:00:00.000Z') },
  });
  const result = await ops.handle('!remember 主人喜欢喝美式');
  assert.equal(result.ok, true);
  assert.ok(appended);
  assert.equal(appended?.kind, 'fact');
  assert.equal(appended?.weight, 0.8);
  assert.ok(appended?.tags.includes('manual'));
});

test('!report 7 覆盖近 7 天并排除更早事件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-report7-'));
  const events = join(dir, 'events.jsonl');
  const rows = [
    { at: '2026-12-01T05:00:00.000Z', type: 'turn', capability: 'L2' },
    { at: '2026-11-28T05:00:00.000Z', type: 'turn', capability: 'L2' },
    { at: '2026-11-21T05:00:00.000Z', type: 'turn', capability: 'L2' },
  ].map((row) => JSON.stringify({ v: 1, chatId: 'c', costCny: 0.01, ...row }));
  await writeFile(events, rows.join('\n') + '\n');
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    storage: fakeStorage([]),
    eventsPath: events,
    clock: { now: () => new Date('2026-12-01T06:00:00.000Z') },
  });
  const result = await ops.handle('!report 7');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('近 7 天'));
  assert.ok(result.text.includes('轮次：2'));
});

test('!forget 归档权重最高的一条记忆', async () => {
  let archived: MemoryRecord | undefined;
  const storage: StoragePort = {
    name: 'fake',
    async append(record) {
      archived = record;
    },
    async query() {
      return [memory('我喜欢喝美式', 0.7), memory('读书是阶梯', 0.5)];
    },
    async get() {
      return null;
    },
  };
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    storage,
    clock: { now: () => new Date('2026-12-01T06:00:00.000Z') },
  });
  const result = await ops.handle('!forget 美式');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('已归档'));
  assert.equal(archived?.status, 'archived');
  assert.ok(archived?.text.includes('美式'));
});

test('!stats 汇总记忆分布与平均权重', async () => {
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    storage: fakeStorage([memory('a', 0.5), memory('b', 0.7), memory('c', 0.3)]),
  });
  const result = await ops.handle('!stats');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('记忆统计：3 条'));
  assert.ok(result.text.includes('平均权重：0.500'));
});

test('!quote 返回一条记忆', async () => {
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    storage: fakeStorage([memory('读书是人生的阶梯', 0.8)]),
  });
  const result = await ops.handle('!quote');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('读书是人生的阶梯'));
});

test('!logs 会把 token/key 脱敏', async () => {
  const ops = new OpsHandler(async () => ({
    stdout: 'dsh web: http://127.0.0.1:39349/?token=secret123 password=abc',
    stderr: '',
  }));
  const result = await ops.handle('!logs tidepool 5');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('[redacted]'));
  assert.ok(!result.text.includes('secret123'));
  assert.ok(!result.text.includes('password=abc'));
});

test('!denied 汇总最近被拒操作', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-denied-'));
  const audit = join(dir, 'audit.jsonl');
  await writeFile(
    audit,
    [
      JSON.stringify({ v: 1, at: '2026-12-01T15:00:00Z', actor: 'fish', tool: 'run', args: {}, decision: 'allow', reason: 'ok' }),
      JSON.stringify({ v: 1, at: '2026-12-01T15:01:00Z', actor: 'fish', tool: 'run', args: {}, decision: 'deny', reason: 'bash 不在白名单' }),
    ].join('\n') + '\n',
  );
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    auditPath: audit,
  });
  const result = await ops.handle('!denied');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('bash 不在白名单'));
  await rm(dir, { recursive: true, force: true });
});

test('!search 联网查资料', async () => {
  const ops = new OpsHandler({
    exec: fakeExec([]),
    search: {
      search: async () => [{ title: '北京天气', url: 'https://weather.example/', snippet: '晴 12℃' }],
    },
  });

  const result = await ops.handle('!search 北京天气');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('https://weather.example/'));
  assert.ok(result.text.includes('晴 12℃'));

  const alias = await ops.handle('!查 北京天气');
  assert.equal(alias.ok, true);

  const missing = await ops.handle('!search');
  assert.equal(missing.ok, false);
});

test('!换图 没有图时给用法，有图时存立绘', async () => {
  const ops = new OpsHandler(fakeExec([]));
  const missing = await ops.handle('!换图');
  assert.equal(missing.ok, false);
  assert.match(missing.text, /把图片和 !换图/);

  const saved: string[] = [];
  const withSave = new OpsHandler({
    saveAsset: async (_data, mime) => {
      saved.push(mime);
      return true;
    },
  });
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-ops-'));
  const file = join(dir, 'a.png');
  await writeFile(file, png);
  const done = await withSave.handle('!换图', { images: [{ file }] });
  assert.equal(done.ok, true);
  assert.deepEqual(saved, ['image/png']);
  await rm(dir, { recursive: true, force: true });
});

test('!memes / !meme：没配置就给提示', async () => {
  const ops = new OpsHandler(fakeExec([]));
  const stats = await ops.handle('!memes');
  assert.equal(stats.ok, true);
  assert.equal(stats.text, '表情包模块未配置。');

  const pick = await ops.handle('!meme 猫');
  assert.equal(pick.ok, false);
  assert.equal(pick.text, '没有「猫」的表情包。');
  const any = await ops.handle('!meme');
  assert.equal(any.ok, false);
  assert.equal(any.text, '库里还没有表情包。');
});

test('!why 解释最近判断与今日沉默原因', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-why-'));
  const eventsPath = join(dir, 'events.jsonl');
  await writeFile(
    eventsPath,
    [
      JSON.stringify({ v: 1, at: '2026-12-01T10:47:28.000Z', type: 'turn', chatId: 'g', reason: 'owner-chat', tier: 'fast', activity: 'peak', priceLabel: 'peak', multiplier: 1, costCny: 0.0005 }),
      JSON.stringify({ v: 1, at: '2026-12-01T10:47:40.000Z', type: 'ignore', chatId: 'g', reason: 'peak-mention-only', activity: 'peak', multiplier: 1 }),
      JSON.stringify({ v: 1, at: '2026-12-01T10:48:00.000Z', type: 'ignore', chatId: 'g', reason: 'casual-miss', activity: 'offpeak', multiplier: 0.5 }),
    ].join('\n'),
  );
  const ops = new OpsHandler({
    eventsPath,
    clock: { now: () => new Date('2026-12-01T13:00:00.000Z') },
  });
  const result = await ops.handle('!why');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('主人在聊'), result.text);
  assert.ok(result.text.includes('峰价只回被叫'), result.text);
  assert.ok(result.text.includes('回 1 次 / 沉默 2 次'), result.text);
  assert.ok(result.text.includes('峰价 ×1.0'), result.text);
  await rm(dir, { recursive: true, force: true });
});

test('!drive 显示今日主动性与闸门配置', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-drive-'));
  const eventsPath = join(dir, 'events.jsonl');
  await writeFile(
    eventsPath,
    [
      JSON.stringify({ v: 1, at: '2026-12-01T10:03:00.000Z', type: 'proactive', chatId: '1', capability: 'L2', reason: 'initiative:silence', costCny: 0.0008 }),
      JSON.stringify({ v: 1, at: '2026-12-01T11:30:00.000Z', type: 'proactive', chatId: '1', capability: 'L2', reason: 'initiative:memory', costCny: 0.0009 }),
      JSON.stringify({ v: 1, at: '2026-11-30T10:00:00.000Z', type: 'proactive', chatId: '1', capability: 'L2', reason: 'initiative:silence', costCny: 0.0005 }),
    ].join('\n'),
  );
  const ops = new OpsHandler({
    eventsPath,
    clock: { now: () => new Date('2026-12-01T13:00:00.000Z') },
    initiative: { enabled: true, dailyMax: 4, minGapMinutes: 120, silenceHours: 3, budgetSharePercent: 30 },
  });
  const result = await ops.handle('!drive');
  assert.equal(result.ok, true);
  assert.ok(result.text.includes('今天主动 2 / 4 次'), result.text);
  assert.ok(result.text.includes('想你了'), result.text);
  assert.ok(result.text.includes('想起一件事'), result.text);
  await rm(dir, { recursive: true, force: true });
});
