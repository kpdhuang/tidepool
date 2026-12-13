import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectOperationalHealth } from '../src/dashboard/operational-health.js';
import { createDashboardServer } from '../src/dashboard/server.js';

const at = '2026-12-13T10:10:00.000Z';
const now = () => new Date('2026-12-13T10:12:00.000Z');

test('operational health exposes evidence, not source data', async t => {
  const root = await mkdtemp(join(tmpdir(), 'tidepool-health-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'data/reports'), { recursive: true });
  await writeFile(join(root, 'data/reports/health-latest.json'), JSON.stringify({ at, checks: [{ name: 'onebot', ok: false, detail: 'handshake error: private-token' }] }));
  const traces = [
    { v: 1, event: 'qq.send', status: 'ok', at, traceId: 'private-token' },
    { v: 1, event: 'qq.send', status: 'skip', at: now().toISOString() },
    { v: 1, event: 'qq.model', status: 'error', at: '2026-11-13T10:10:00Z' },
    { v: 1, event: 'model.usage', status: 'ok', at, usage: { private: 'private-token' } },
  ];
  const server = createDashboardServer({ root, now, fetchImpl: async () => new Response(null), exec: async (file, args) => ({
    stdout: file === 'journalctl' ? `private-token\n${traces.map(row => JSON.stringify(row)).join('\n')}` :
      `LoadState=loaded\nActiveState=active\nResult=success\nExecMainExitTimestampMonotonic=${args.at(-1) === 'tidepool-research.service' ? 1 : 0}`,
    stderr: 'private-token',
  }) });
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const res = await fetch(`${base}/api/operational-health`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control') ?? '', /no-store/);
  const text = await res.text();
  assert.doesNotMatch(text, /private-token|traceId|usage/);
  const health = JSON.parse(text);
  assert.deepEqual(health.qq, { bridge: { status: 'error', at }, receive: { status: 'unknown' } });
  assert.deepEqual(health.model, { status: 'ok', at });
  assert.deepEqual(health.send, { status: 'ok', at });
  assert.deepEqual(health.terminal.local, { process: 'ok', page: 'ok', client: 'unknown' });
  assert.deepEqual(health.terminal.remote, { process: 'ok', client: { status: 'unknown' } });
  assert.deepEqual(health.jobs.find((job: { name: string }) => job.name === 'research'), { name: 'research', schedule: 'ok', lastRun: 'ok' });
  assert.equal(health.jobs.find((job: { name: string }) => job.name === 'maintenance').lastRun, 'unknown');
  assert.match(await (await fetch(base)).text(), /id="operationalHealth"/);
});

test('missing, stale, and deliberately paused evidence are not reported healthy', async t => {
  const root = await mkdtemp(join(tmpdir(), 'tidepool-health-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'data/reports'), { recursive: true });
  const report = join(root, 'data/reports/health-latest.json');
  await writeFile(report, JSON.stringify({ at: '2026-12-13T09:00:00Z', checks: [{ name: 'onebot', ok: true, detail: 'handshake ok' }] }));
  const probe = () => collectOperationalHealth({ root, now, exec: async () => { throw new Error('unavailable'); }, fetchImpl: async () => { throw new Error('unavailable'); } });
  assert.deepEqual((await probe()).qq.bridge, { status: 'unknown' });
  await writeFile(report, JSON.stringify({ at, checks: [{ name: 'onebot', ok: true, detail: 'skipped: quiet hours' }] }));
  assert.deepEqual((await probe()).qq.bridge, { status: 'unknown' });
  await writeFile(join(root, 'data/login-paused'), 'ignored');
  const health = await probe();
  assert.deepEqual(health.qq.bridge, { status: 'paused' });
  assert.equal(health.terminal.local.page, 'error');
  assert.equal(health.terminal.remote.process, 'unknown');
  const remoteEvidence = await collectOperationalHealth({ root, now, fetchImpl: async () => new Response(null), exec: async (file, args) => ({
    stdout: file === 'journalctl' && args.includes('tidepool-remote-terminal.service') ? JSON.stringify({ __REALTIME_TIMESTAMP: String(Date.parse(at) * 1000), MESSAGE: JSON.stringify({ event: 'terminal.ws', result: 'connected', secret: 'private-token' }) }) : '',
    stderr: '',
  }) });
  assert.deepEqual(remoteEvidence.terminal.remote.client, { status: 'ok', at });
});
