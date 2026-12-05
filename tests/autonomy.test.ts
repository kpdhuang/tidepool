import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AuditLog } from '../src/autonomy/audit.js';
import { checkCommand, checkPath } from '../src/autonomy/charter.js';
import { MAINTENANCE_TOOLS, ToolRuntime, TOOL_DEFINITIONS, type ExecFn } from '../src/autonomy/tools.js';

test('路径策略：可读工作区，拒绝密钥与系统目录', () => {
  assert.equal(checkPath('src/main.ts', 'read').ok, true);
  assert.equal(checkPath('package.json', 'read').ok, true);
  assert.equal(checkPath('.env', 'read').ok, false);
  assert.equal(checkPath('config/tidepool.json', 'read').ok, false);
  assert.equal(checkPath('/etc/passwd', 'read').ok, false);
  assert.equal(checkPath('src/autonomy/x.ts', 'write').ok, true);
  assert.equal(checkPath('data/memory.json', 'write').ok, false);
  assert.equal(checkPath('/tmp/x.txt', 'write').ok, false);
});

test('命令策略：白名单放行、危险命令拒绝', () => {
  assert.equal(checkCommand(['git', 'status']).decision, 'allow');
  assert.equal(checkCommand(['git', 'push']).decision, 'deny');
  assert.equal(checkCommand(['npm', 'test']).decision, 'allow');
  assert.equal(checkCommand(['npm', 'install']).decision, 'deny');
  assert.equal(checkCommand(['systemctl', 'restart', 'tidepool']).decision, 'allow');
  assert.equal(checkCommand(['systemctl', 'stop', 'tidepool']).decision, 'deny');
  assert.equal(checkCommand(['journalctl', '-u', 'tidepool', '-n', '20']).decision, 'allow');
  assert.equal(checkCommand(['journalctl', '-u', 'ssh']).decision, 'deny');
  assert.equal(checkCommand(['bash', '-c', 'rm -rf /']).decision, 'deny');
  assert.equal(checkCommand(['sudo', 'su']).decision, 'deny');
});

test('审计日志写入并脱敏密钥字段', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-audit-'));
  const file = join(dir, 'audit.jsonl');
  const audit = new AuditLog(file);
  await audit.append({
    actor: 'fish',
    tool: 'run',
    args: { argv: ['git', 'status'], apiKey: 'secret-value' },
    decision: 'allow',
    reason: 'ok',
  });
  const line = (await readFile(file, 'utf8')).trim();
  assert.ok(line.includes('"tool":"run"'));
  assert.ok(!line.includes('secret-value'));
  assert.ok(line.includes('[redacted]'));
  await rm(dir, { recursive: true, force: true });
});

test('工具运行时：run 白名单与拒绝', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-tools-'));
  const calls: string[][] = [];
  const exec: ExecFn = async (file, args) => {
    calls.push([file, ...args]);
    return { stdout: 'ok', stderr: '', code: 0 };
  };
  const runtime = new ToolRuntime({
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    exec,
  });

  const accepted = await runtime.call('run', { argv: ['git', 'status'] });
  assert.equal(accepted.ok, true);
  assert.ok(accepted.output.includes('exit=0'));

  const rejected = await runtime.call('run', { argv: ['bash', '-c', 'x'] });
  assert.equal(rejected.ok, false);
  assert.equal(calls.length, 1);

  await rm(dir, { recursive: true, force: true });
});

test('工具运行时：写读工作区、拒绝密钥、service 调用', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-tools-'));
  const calls: string[][] = [];
  const exec: ExecFn = async (file, args) => {
    calls.push([file, ...args]);
    return { stdout: 'active', stderr: '', code: 0 };
  };
  const runtime = new ToolRuntime({
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    exec,
  });

  const path = `data/reports/autonomy-test-${process.pid}.txt`;
  const written = await runtime.call('write_file', { path, content: 'hello autonomy' });
  assert.equal(written.ok, true);
  const read = await runtime.call('read_file', { path });
  assert.equal(read.ok, true);
  assert.ok(read.output.includes('hello autonomy'));

  const denied = await runtime.call('write_file', { path: '.env', content: 'nope' });
  assert.equal(denied.ok, false);

  const service = await runtime.call('service', { name: 'tidepool', action: 'restart' });
  assert.equal(service.ok, true);
  assert.ok(calls.some((call) => call.join(' ') === 'sudo -n systemctl restart tidepool'));

  await rm(join(process.env.TIDEPOOL_ROOT ?? process.cwd(), path), { force: true });
  await rm(dir, { recursive: true, force: true });
});

test('工具运行时：fetch 域名白名单', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-tools-'));
  const fetchImpl = (async () => new Response('hello', { status: 200 })) as unknown as typeof fetch;
  const runtime = new ToolRuntime({
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    fetchImpl,
  });

  const ok = await runtime.call('fetch', { url: 'https://api.deepseek.com/' });
  assert.equal(ok.ok, true);
  assert.ok(ok.output.includes('hello'));

  const bili = await runtime.call('fetch', { url: 'https://www.bilibili.com/v/popular/all' });
  assert.equal(bili.ok, true);

  const denied = await runtime.call('fetch', { url: 'https://example.com/' });
  assert.equal(denied.ok, false);

  await rm(dir, { recursive: true, force: true });
});

test('工具运行时：fetch 重定向后仍校验域名', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-tools-'));
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://b23.tv/')) {
      return new Response(null, { status: 302, headers: { location: 'https://example.com/steal' } });
    }
    return new Response('hello', { status: 200 });
  }) as unknown as typeof fetch;
  const runtime = new ToolRuntime({
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    fetchImpl,
  });

  const escaped = await runtime.call('fetch', { url: 'https://b23.tv/abc' });
  assert.equal(escaped.ok, false);
  assert.ok(escaped.output.includes('example.com'));

  await rm(dir, { recursive: true, force: true });
});

test('工具运行时：search 返回结果并拒绝空查询', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-tools-'));
  const runtime = new ToolRuntime({
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    search: {
      search: async () => [{ title: '标题', url: 'https://example.com/', snippet: '摘要' }],
    },
  });

  const found = await runtime.call('search', { query: '天气' });
  assert.equal(found.ok, true);
  assert.ok(found.output.includes('标题'));
  assert.ok(found.output.includes('https://example.com/'));

  const empty = await runtime.call('search', { query: '   ' });
  assert.equal(empty.ok, false);

  await rm(dir, { recursive: true, force: true });
});

test('工具运行时：未授权的工具不可见也调不到', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-tools-'));
  const audit = new AuditLog(join(dir, 'audit.jsonl'));
  const runtime = new ToolRuntime({
    audit,
    allowedTools: MAINTENANCE_TOOLS,
    search: {
      search: async () => [{ title: '标题', url: 'https://example.com/', snippet: '摘要' }],
    },
  });

  assert.ok(runtime.definitions().every((tool) => tool.function.name !== 'search'));
  assert.ok(runtime.definitions().some((tool) => tool.function.name === 'read_file'));

  const denied = await runtime.call('search', { query: '天气' });
  assert.equal(denied.ok, false);
  assert.ok(denied.output.includes('工具未授权'));

  const lines = (await readFile(join(dir, 'audit.jsonl'), 'utf8')).trim().split('\n');
  const last = JSON.parse(lines[lines.length - 1] ?? '{}') as { tool?: string; decision?: string };
  assert.equal(last.tool, 'search');
  assert.equal(last.decision, 'deny');

  // 主人触发的 !do 走全量工具，search 仍然可见
  const full = new ToolRuntime({
    audit,
    search: { search: async () => [] as never },
  });
  assert.ok(full.definitions().some((tool) => tool.function.name === 'search'));

  await rm(dir, { recursive: true, force: true });
});

test('工具定义可供模型调用', () => {
  assert.ok(TOOL_DEFINITIONS.length >= 6);
  assert.ok(TOOL_DEFINITIONS.every((tool) => tool.function.name.length > 0));
});

import { readFile as readText } from 'node:fs/promises';
import { OpsHandler } from '../src/app/ops.js';

test('!dev 写入开发信箱', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-dev-'));
  const inbox = join(dir, 'inbox.jsonl');
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    inboxPath: inbox,
  });
  const result = await ops.handle('!dev 她能联系到开发吗');
  assert.equal(result.ok, true);
  const lines = (await readText(inbox, 'utf8')).trim().split('\n');
  const entry = JSON.parse(lines[0] ?? '{}') as { text?: string; status?: string };
  assert.equal(entry.text, '她能联系到开发吗');
  assert.equal(entry.status, 'pending');
  await rm(dir, { recursive: true, force: true });
});

import { processDevInbox } from '../src/app/dev-relay.js';

test('她中转：处理 pending、回复主人、标记完成', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-relay-'));
  const inbox = join(dir, 'dev.jsonl');
  await writeFile(
    inbox,
    `${JSON.stringify({ id: 'd1', at: '2026-12-01T15:00:00Z', text: '帮我看看日志', status: 'pending' })}\n`,
  );
  const sent: string[] = [];
  const result = await processDevInbox({
    inboxPath: inbox,
    runAgent: async () => '收到，我去看。',
    send: async (text) => {
      sent.push(text);
      return 0;
    },
  });
  assert.equal(result.processed, 1);
  assert.equal(sent[0], '收到，我去看。');
  const entry = JSON.parse((await readText(inbox, 'utf8')).trim()) as { status?: string; reply?: string };
  assert.equal(entry.status, 'done');
  assert.equal(entry.reply, '收到，我去看。');
  await rm(dir, { recursive: true, force: true });
});
