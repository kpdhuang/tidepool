import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { loadConfig } from '../config.js';
import { sendPrivate } from './qq-send.js';

const execFileAsync = promisify(execFile);

async function run(file: string, args: string[]): Promise<{ stdout: string; ok: boolean }> {
  try {
    const { stdout } = await execFileAsync(file, args, { cwd: process.cwd(), timeout: 120_000, maxBuffer: 2_000_000 });
    return { stdout: stdout.trim(), ok: true };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string };
    return { stdout: `${err.stdout ?? ''}${err.stderr ?? ''}`.trim(), ok: false };
  }
}

const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');

const tests = await run('npm', ['test']);
const pass = /ℹ pass (\d+)/.exec(tests.stdout)?.[1] ?? '?';
const fail = /ℹ fail (\d+)/.exec(tests.stdout)?.[1] ?? '?';

const gitLog = (await run('git', ['log', '--oneline', '-8'])).stdout;
const dirty = (await run('git', ['status', '--short'])).stdout;

const services: string[] = [];
for (const service of ['tidepool', 'dsh-web', 'wifi-prefer-hotspot']) {
  const state = await run('systemctl', ['is-active', service]);
  services.push(`${service}=${state.stdout || 'unknown'}`);
}
const napcat = await run('sudo', ['-n', 'docker', 'ps', '--filter', 'name=napcat', '--format', '{{.Status}}']);
services.push(`napcat=${napcat.stdout || 'not running'}`);

const sockets = await run('ss', ['-tn']);
const qqConnected = sockets.stdout.split('\n').filter((line) => line.includes(':3001')).length > 0;

let stickerCount = 0;
try {
  const doc = JSON.parse(await readFile('data/stickers.json', 'utf8')) as { records?: unknown[] };
  stickerCount = doc.records?.length ?? 0;
} catch {
  stickerCount = 0;
}

let auditFailures = 0;
try {
  const raw = await readFile('data/audit.jsonl', 'utf8');
  auditFailures = raw.split('\n').filter((line) => line.includes('"ok":false')).length;
} catch {
  auditFailures = 0;
}

const message = [
  '【22:00 晚间报告】',
  `测试：${pass} 通过 / ${fail} 失败`,
  `服务：${services.join('，')}`,
  `QQ：${qqConnected ? '3001 已连' : '3001 未连'}`,
  `表情包：${stickerCount} 张`,
  `审计失败：${auditFailures} 条`,
  '待你拍板：SSH 公钥、6099 限制、视觉 key、表情包阈值',
].join('\n');

const report = [
  `# 晚间报告 2026-12-01`,
  '',
  '## 测试',
  '```',
  tests.stdout.slice(0, 1000),
  '```',
  '',
  '## 服务',
  '```',
  ...services,
  '```',
  '',
  '## 最近提交',
  '```',
  gitLog,
  '```',
  '',
  '## 未提交变更',
  '```',
  dirty || '(clean)',
  '```',
  '',
  `表情包：${stickerCount} 张；审计失败：${auditFailures}`,
].join('\n');

await mkdir('data/reports', { recursive: true });
await writeFile('data/reports/evening-2026-12-01.md', report, { encoding: 'utf8', mode: 0o600 });

const owner = config.ownerIds[0];
if (process.env.EVENING_DRY !== '1') {
  if (owner !== undefined) {
    const code = await sendPrivate(config.transport, owner, message);
    console.error(`qq retcode=${code}`);
  }
  await execFileAsync('sudo', ['-n', 'systemctl', 'disable', '--now', 'tidepool-evening-report.timer']).catch(() => undefined);
} else {
  console.error('dry-run: 未发送 QQ，未关闭 timer');
}
console.log(message);
