import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ProposalStore } from '../src/proposals/store.js';
import { OpsHandler } from '../src/app/ops.js';

test('提案库追加/查找/状态', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-proposals-'));
  const store = new ProposalStore(join(dir, 'proposals.jsonl'));
  await store.append({
    id: 'p1',
    at: '2026-12-01T00:00:00Z',
    title: '一个点子',
    benefit: '省 token',
    source: 'github',
    status: 'pending',
  });
  assert.equal((await store.find('p1'))?.title, '一个点子');
  await store.setStatus('p1', 'approved');
  assert.equal((await store.find('p1'))?.status, 'approved');
  await rm(dir, { recursive: true, force: true });
});

test('!yes 会批准并投递开发任务，!no 会拒绝', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-proposals-'));
  const proposals = join(dir, 'proposals.jsonl');
  const inbox = join(dir, 'inbox.jsonl');
  const store = new ProposalStore(proposals);
  await store.append({
    id: 'p2',
    at: '2026-12-01T00:00:00Z',
    title: '表情包检索',
    benefit: '回图更准',
    source: 'github',
    status: 'pending',
  });
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    proposalsPath: proposals,
    inboxPath: inbox,
  });
  const yes = await ops.handle('!yes p2');
  assert.equal(yes.ok, true);
  assert.equal((await store.find('p2'))?.status, 'approved');
  const lines = (await readFile(inbox, 'utf8')).trim().split('\n');
  assert.ok(lines[0]?.includes('表情包检索'));

  await store.append({
    id: 'p3',
    at: '2026-12-01T00:00:00Z',
    title: '不做的点子',
    benefit: '没用',
    source: 'github',
    status: 'pending',
  });
  const no = await ops.handle('!no p3');
  assert.equal(no.ok, true);
  assert.equal((await store.find('p3'))?.status, 'rejected');
  await rm(dir, { recursive: true, force: true });
});

import { shouldScan } from '../src/proposals/gate.js';

test('GitHub 扫描 14 天闸门', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  assert.equal(shouldScan(undefined, now), true);
  assert.equal(shouldScan('2026-11-20T00:00:00Z', now), false);
  assert.equal(shouldScan('2026-11-01T00:00:00Z', now), true);
});
