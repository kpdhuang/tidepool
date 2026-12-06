import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createQqBackend, NapCatBackend, SnowLumaBackend } from '../src/dashboard/qq-backend.js';

const png = Buffer.from('fake-qr-png');

test('NapCatBackend：docker cp 同步二维码、读取、重启', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-qb-'));
  const calls: string[][] = [];
  const exec = (async (file: string, args: string[]) => {
    calls.push([file, ...args]);
    if (args[0] === 'cp') {
      await writeFile(args[args.length - 1] ?? '', png);
      return { stdout: '', stderr: '' };
    }
    if (args[0] === 'inspect') return { stdout: 'mlikiowa/napcat-docker:v4.18.42\n', stderr: '' };
    return { stdout: '', stderr: '' };
  }) as unknown as typeof import('node:child_process').execFile.__promisify__;
  const backend = new NapCatBackend({ container: 'napcat' }, exec);
  assert.equal(await backend.syncQr(dir), true);
  assert.deepEqual(await backend.qr(dir), png);
  assert.ok((await backend.qrMtime(dir)) !== undefined);
  await backend.restart();
  assert.ok(calls.some((call) => call.includes('restart') && call.includes('napcat')));
  assert.match((await backend.version()) ?? '', /napcat-docker/);
  await rm(dir, { recursive: true, force: true });
});

test('SnowLumaBackend：先占位，重启给明确错误', async () => {
  const backend = new SnowLumaBackend();
  assert.equal(await backend.syncQr('/tmp'), false);
  await assert.rejects(() => backend.restart(), /还没实现/);
});

test('工厂按 TIDEPOOL_QQ_BACKEND 选择后端', () => {
  assert.equal(createQqBackend({} as NodeJS.ProcessEnv).name, 'napcat');
  assert.equal(createQqBackend({ TIDEPOOL_QQ_BACKEND: 'snowluma' } as NodeJS.ProcessEnv).name, 'snowluma');
});
