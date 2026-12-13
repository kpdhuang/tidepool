import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer, request as httpRequest } from 'node:http';
import { test } from 'node:test';
import { collectSummary } from '../src/dashboard/collect.js';
import { createDashboardServer } from '../src/dashboard/server.js';
import {
  parseJsonl,
  parseTimers,
  summarizeAudit,
  summarizeEvents,
  summarizeMemory,
} from '../src/dashboard/summary.js';

const NOW = new Date('2026-12-01T09:30:00Z'); // 北京时间 17:30

test('事件聚合：今日成本、沉默、小时桶、最近排序', () => {
  const events = [
    { type: 'turn', at: '2026-12-01T09:00:00Z', chatId: '1', tier: 'strong', reason: 'owner-question', costCny: 0.01, promptTokens: 100, completionTokens: 20 },
    { type: 'turn', at: '2026-12-01T08:00:00Z', chatId: '1', tier: 'fast', reason: 'owner-chat', costCny: 0.02, promptTokens: 100, completionTokens: 10 },
    { type: 'ignore', at: '2026-12-01T08:30:00Z', chatId: '2', reason: 'peak-mention-only' },
    { type: 'turn', at: '2026-11-30T15:00:00Z', chatId: '2', tier: 'fast', reason: 'old', costCny: 5 },
    { type: 'turn', at: 'not-a-date' },
  ];

  const summary = summarizeEvents(events, NOW, 1);
  assert.equal(summary.date, '2026-12-01');
  assert.equal(summary.turns, 2);
  assert.ok(Math.abs(summary.costCny - 0.03) < 1e-9);
  assert.equal(summary.ignores, 1);
  assert.deepEqual(summary.tokens, { prompt: 200, completion: 30 });
  assert.equal(summary.hourly[17], 1);
  assert.equal(summary.hourly[16], 1);
  assert.equal(summary.recent[0]?.at, '2026-12-01T09:00:00Z');
  assert.equal(summary.recent.length, 4);
  assert.equal(summary.byReason[0]?.reason, 'owner-question');
  assert.equal(summary.byReason[0]?.count, 1);
});

test('记忆聚合：归档不计，按创建时间取最近', () => {
  const summary = summarizeMemory([
    { text: 'a', kind: 'fact', weight: 0.8, createdAt: '2026-12-01T08:00:00Z' },
    { text: 'b', kind: 'fact', weight: 0.6, createdAt: '2026-12-01T09:00:00Z' },
    { text: 'c', kind: 'episode', weight: 0.4, createdAt: '2026-12-01T10:00:00Z', status: 'archived' },
  ]);

  assert.equal(summary.total, 2);
  assert.deepEqual(summary.byKind, [{ kind: 'fact', count: 2 }]);
  assert.ok(Math.abs(summary.avgWeight - 0.7) < 1e-9);
  assert.equal(summary.recent[0]?.text, 'b');
  assert.equal(summary.recent.length, 2);
});

test('审计聚合：只统计今天的拒绝', () => {
  const summary = summarizeAudit(
    [
      { at: '2026-12-01T09:00:00Z', tool: 'fetch', decision: 'deny', reason: '域名不在白名单' },
      { at: '2026-12-01T08:00:00Z', tool: 'search', decision: 'deny', reason: '工具未授权: search' },
      { at: '2026-12-01T08:00:00Z', tool: 'run', decision: 'allow', reason: 'ok' },
      { at: '2026-11-30T08:00:00Z', tool: 'fetch', decision: 'deny', reason: 'old' },
    ],
    NOW,
  );

  assert.equal(summary.deniedToday, 2);
  assert.equal(summary.totalToday, 3);
  assert.equal(summary.recentDenied[0]?.tool, 'fetch');
});

test('定时任务解析：过滤非 tidepool 单元并按下次时间排序', () => {
  const timers = parseTimers(
    JSON.stringify([
      { unit: 'tidepool-b.timer', activates: 'tidepool-b.service', next: 1764570000000000 },
      { unit: 'apt-daily.timer', activates: 'apt-daily.service', next: 1 },
      { unit: 'tidepool-a.timer', activates: 'tidepool-a.service', next: 1764560000000000 },
      { unit: 'tidepool-off.timer', next: 0 },
    ]),
  );

  assert.deepEqual(timers.map((timer) => timer.unit), [
    'tidepool-a.timer',
    'tidepool-b.timer',
    'tidepool-off.timer',
  ]);
  assert.equal(timers[2]?.nextAt, undefined);
  assert.equal(parseTimers('not json').length, 0);
});

test('JSONL 解析跳过坏行', () => {
  assert.deepEqual(parseJsonl<{ a: number }>('{"a":1}\n坏行\n{"a":2}\n'), [{ a: 1 }, { a: 2 }]);
});

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'tidepool-dash-'));
  await mkdir(join(root, 'data', 'reports'), { recursive: true });
  await mkdir(join(root, 'config'), { recursive: true });
  await writeFile(
    join(root, 'config', 'tidepool.json'),
    JSON.stringify({
      model: { model: 'deepseek-chat', apiKey: 'should-not-leak' },
      vision: { provider: 'blip', baseUrl: 'http://127.0.0.1:11435' },
      policy: { dailyCostCny: 1, allowedGroups: ['1', '2'] },
    }),
  );
  await writeFile(
    join(root, 'data', 'events.jsonl'),
    [
      JSON.stringify({ type: 'turn', at: '2026-12-01T09:00:00Z', chatId: '1', tier: 'fast', reason: 'owner-chat', costCny: 0.02, promptTokens: 10, completionTokens: 2 }),
      JSON.stringify({ type: 'ignore', at: '2026-12-01T08:00:00Z', chatId: '2', reason: 'peak-mention-only' }),
    ].join('\n'),
  );
  await writeFile(
    join(root, 'data', 'memory.json'),
    JSON.stringify({
      v: 1,
      records: [
        { id: 'm1', text: '主人住在南京', kind: 'fact', weight: 0.9, createdAt: '2026-12-01T08:00:00Z', status: 'active' },
        { id: 'm2', text: '喜欢猫', kind: 'preference', weight: 0.7, createdAt: '2026-12-01T09:00:00Z', status: 'active' },
      ],
    }),
  );
  await writeFile(
    join(root, 'data', 'audit.jsonl'),
    [
      JSON.stringify({ at: '2026-12-01T09:00:00Z', actor: 'fish', tool: 'search', decision: 'deny', reason: '工具未授权: search' }),
      JSON.stringify({ at: '2026-12-01T08:00:00Z', actor: 'fish', tool: 'run', decision: 'allow', reason: 'ok' }),
    ].join('\n'),
  );
  await writeFile(
    join(root, 'data', 'interests.json'),
    JSON.stringify({ v: 1, likes: ['科技', '猫'], dislikes: ['八卦'], updatedAt: '2026-12-01T00:00:00Z' }),
  );
  await writeFile(
    join(root, 'data', 'curiosity-state.json'),
    JSON.stringify({ v: 1, date: '2026-12-01', sentToday: 1, lastSentAt: '2026-12-01T08:00:00Z', seen: [], lastItem: { id: 'BV1', title: '一个视频', url: 'https://www.bilibili.com/video/BV1' } }),
  );
  await writeFile(
    join(root, 'data', 'dev-inbox.jsonl'),
    [
      JSON.stringify({ id: 'd1', at: '2026-12-01T01:00:00Z', text: '帮我改个策略', status: 'done', reply: '好了' }),
      JSON.stringify({ id: 'd2', at: '2026-12-01T02:00:00Z', text: '再加个功能', status: 'pending' }),
    ].join('\n'),
  );
  await writeFile(join(root, 'data', 'proposals.jsonl'), JSON.stringify({ id: 'p1' }) + '\n');
  await writeFile(
    join(root, 'data', 'reports', 'health-latest.json'),
    JSON.stringify({ at: '2026-12-01T09:00:00Z', ok: true, checks: [{ name: 'tests', ok: true, detail: '159 通过' }] }),
  );
  return root;
}

const fakeExec = async (file: string, args: string[]) => {
  if (file === 'systemctl' && args[0] === 'list-timers') {
    return {
      stdout: JSON.stringify([
        { unit: 'tidepool-curiosity.timer', activates: 'tidepool-curiosity.service', next: 1764570000000000 },
      ]),
      stderr: '',
    };
  }
  if (file === 'systemctl' && args[0] === 'is-active') {
    return { stdout: 'active\nactive\nactive\n', stderr: '' };
  }
  if (file === 'ss') {
    return { stdout: 'ESTAB 0 0 127.0.0.1:3001 127.0.0.1:50000\n', stderr: '' };
  }
  return { stdout: '', stderr: '' };
};

const fakeFetch = (async () =>
  new Response(JSON.stringify({ ok: true, model: 'blip-image-captioning-base' }), { status: 200 })) as unknown as typeof fetch;

test('汇总接口：读数、脱敏、服务与定时任务', async () => {
  const root = await makeRoot();
  const summary = await collectSummary({ root, exec: fakeExec, fetchImpl: fakeFetch, now: () => NOW });

  assert.equal(summary.config.model, 'deepseek-chat');
  assert.equal(summary.config.dailyCostCny, 1);
  assert.equal(summary.config.allowedGroups, 2);
  assert.equal(JSON.stringify(summary).includes('should-not-leak'), false);
  assert.equal(summary.services.tidepool, 'active');
  assert.equal(summary.services.qqConnections, 1);
  assert.equal(summary.vision?.ok, true);
  assert.equal(summary.memory.total, 2);
  assert.equal(summary.audit.deniedToday, 1);
  assert.equal(summary.interests.likes[0], '科技');
  assert.equal(summary.interests.sentToday, 1);
  assert.equal(summary.interests.lastItem?.title, '一个视频');
  assert.equal(summary.devInbox.total, 2);
  assert.equal(summary.devInbox.last[0]?.text, '再加个功能');
  assert.equal(summary.proposals, 1);
  assert.equal(summary.health?.ok, true);
  assert.equal(summary.timers[0]?.unit, 'tidepool-curiosity.timer');

  await rm(root, { recursive: true, force: true });
});

test('HTTP：只读路由', async () => {
  const root = await makeRoot();
  const server = createDashboardServer({ root, exec: fakeExec, fetchImpl: fakeFetch, now: () => NOW });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes('Tidepool 仪表盘'));

  const api = await fetch(`${base}/api/summary`);
  assert.equal(api.status, 200);
  const body = (await api.json()) as { today: { turns: number } };
  assert.equal(body.today.turns, 1);

  assert.equal((await fetch(`${base}/nope`)).status, 404);
  assert.equal((await fetch(`${base}/api/summary`, { method: 'POST' })).status, 405);

  const why = await fetch(`${base}/api/why?limit=5`);
  assert.equal(why.status, 200);
  const whyBody = (await why.json()) as { items: { action: string; label: string }[] };
  assert.ok(whyBody.items.length >= 1);
  assert.ok(['reply', 'silent'].includes(whyBody.items[0]?.action ?? ''));
  assert.ok((whyBody.items[0]?.label ?? '').length > 0);

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});

test('伙伴接口：记忆搜索、交代列表、聊天发送', async () => {
  const root = await makeRoot();
  const sent: string[] = [];
  const local: string[] = [];
  const qq = {
    snapshot: async () => ({ connected: true, messages: [] }),
    appendLocal: (text: string) => {
      local.push(text);
    },
  };
  const agent = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => { body += chunk.toString(); });
    request.on('end', () => {
      const parsed = JSON.parse(body) as { text?: string };
      sent.push(parsed.text ?? '');
      response.writeHead(202, { 'content-type': 'application/json' });
      response.end('{"ok":true}');
    });
  });
  await new Promise<void>((resolve) => agent.listen(0, '127.0.0.1', resolve));
  const agentPort = (agent.address() as AddressInfo).port;
  const server = createDashboardServer({
    root,
    exec: fakeExec,
    fetchImpl: fakeFetch,
    qq,
    agentUrl: `http://127.0.0.1:${agentPort}/say`,
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  const memory = await (await fetch(`${base}/api/memory?q=猫`)).json() as { items: { text: string }[] };
  assert.equal(memory.items[0]?.text, '喜欢猫');

  const inbox = await (await fetch(`${base}/api/inbox`)).json() as { items: { text: string }[] };
  assert.equal(inbox.items[0]?.text, '再加个功能');

  const created = await fetch(`${base}/api/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: '提醒我交电费' }),
  });
  assert.equal(created.status, 200);
  const tasks = await (await fetch(`${base}/api/tasks`)).json() as {
    items: { id: string; text: string }[];
  };
  assert.equal(tasks.items[0]?.text, '提醒我交电费');

  const done = await fetch(`${base}/api/tasks/done`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: tasks.items[0]?.id }),
  });
  assert.equal(done.status, 200);
  const after = await (await fetch(`${base}/api/tasks`)).json() as { items: unknown[] };
  assert.equal(after.items.length, 0);

  const ok = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: '你好呀' }),
  });
  assert.equal(ok.status, 200);
  assert.deepEqual(sent, ['你好呀']);
  assert.deepEqual(local, ['你好呀']);

  const empty = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: '' }),
  });
  assert.equal(empty.status, 400);

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await new Promise<void>((resolve) => agent.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});

test('HTTP：终端接口需要请求头，且能执行命令', async () => {
  const root = await makeRoot();
  const server = createDashboardServer({ root, exec: fakeExec, fetchImpl: fakeFetch, now: () => NOW });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  const denied = await fetch(`${base}/api/exec`, { method: 'POST', body: JSON.stringify({ cmd: 'echo hi' }) });
  assert.equal(denied.status, 403);

  const ok = await fetch(`${base}/api/exec`, {
    method: 'POST',
    headers: { 'x-requested-with': 'tidepool-terminal' },
    body: JSON.stringify({ cmd: 'echo hi' }),
  });
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as { stdout: string };
  assert.ok(body.stdout.includes('hi'));

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});

test('HTTP：远程打开终端跳转到独立 HTTPS 入口', async () => {
  const root = await makeRoot();
  const server = createDashboardServer({ root, exec: fakeExec, fetchImpl: fakeFetch, now: () => NOW });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  const fetchTerm = (host: string): Promise<{ status: number; location?: string }> =>
    new Promise((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path: '/term', headers: { host } }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode ?? 0, location: res.headers.location }));
      });
      req.on('error', reject);
      req.end();
    });

  const remote = await fetchTerm('your-device.example-tailnet.ts.net');
  assert.equal(remote.status, 302);
  assert.equal(remote.location, 'https://your-device.example-tailnet.ts.net:8444/');

  const local = await fetchTerm('127.0.0.1');
  assert.equal(local.status, 302);
  assert.equal(local.location, 'http://127.0.0.1:7681/');

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});

test('HTTP：本地试聊需要自定义请求头', async () => {
  const root = await makeRoot();
  const server = createDashboardServer({ root, exec: fakeExec, fetchImpl: fakeFetch, now: () => NOW });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const denied = await fetch(`${base}/api/local-chat`, { method: 'POST', body: JSON.stringify({ text: 'hi' }) });
  assert.equal(denied.status, 403);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});

test('设备接口：无 token 401，有 token 返回状态', async () => {
  const root = await makeRoot();
  const server = createDashboardServer({ root, exec: fakeExec, fetchImpl: fakeFetch, now: () => NOW });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  const denied = await fetch(`${base}/api/device/status`);
  assert.equal(denied.status, 401);

  const { readDeviceToken } = await import('../src/dashboard/device.js');
  const token = await readDeviceToken(root);
  const ok = await fetch(`${base}/api/device/status`, { headers: { 'x-device-token': token } });
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as { paused: boolean };
  assert.equal(typeof body.paused, 'boolean');

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});

test('HTTP：DSH 地址给出本机与 tailnet 两个入口', async () => {
  const root = await makeRoot();
  const exec = async (file: string, _args: string[]) => {
    if (file === 'journalctl') {
      return { stdout: 'dsh web: http://127.0.0.1:39349/?token=tok_abc-123\n', stderr: '' };
    }
    if (file === 'systemctl') return { stdout: 'active\n', stderr: '' };
    if (file === 'tailscale') {
      return { stdout: JSON.stringify({ Self: { DNSName: 'kiosk-host.tailnet.test.' } }), stderr: '' };
    }
    return { stdout: '', stderr: '' };
  };
  const server = createDashboardServer({ root, exec, fetchImpl: fakeFetch, now: () => NOW });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  const ok = await fetch(`${base}/api/dsh/url`);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), {
    ok: true,
    url: 'http://127.0.0.1:39349/?token=tok_abc-123',
    remoteUrl: 'https://kiosk-host.tailnet.test:8443/?token=tok_abc-123',
  });

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});

test('HTTP：dsh-web 未运行时 DSH 地址 404', async () => {
  const root = await makeRoot();
  const exec = async (file: string, _args: string[]) => {
    if (file === 'systemctl') return { stdout: 'inactive\n', stderr: '' };
    return { stdout: '', stderr: '' };
  };
  const server = createDashboardServer({ root, exec, fetchImpl: fakeFetch, now: () => NOW });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  const missing = await fetch(`${base}/api/dsh/url`);
  assert.equal(missing.status, 404);

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});
