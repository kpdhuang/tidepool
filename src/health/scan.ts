import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface HealthCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface HealthReport {
  at: string;
  ok: boolean;
  checks: HealthCheck[];
}

export type HealthExec = (
  file: string,
  args: string[],
) => Promise<{ ok: boolean; stdout: string; stderr: string }>;

const defaultExec: HealthExec = async (file, args) => {
  try {
    const { stdout, stderr } = await execFileAsync(file, args, {
      cwd: process.env.TIDEPOOL_ROOT ?? process.cwd(),
      timeout: 120_000,
      maxBuffer: 2_000_000,
    });
    return { ok: true, stdout, stderr };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string };
    return { ok: false, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
  }
};

export function parseTestStats(output: string): { pass: number; fail: number } {
  const pass = Number(/ℹ pass (\d+)/.exec(output)?.[1] ?? 0);
  const fail = Number(/ℹ fail (\d+)/.exec(output)?.[1] ?? 1);
  return { pass, fail };
}

/**
 * 零模型健康巡检：测试、服务、QQ、审计、磁盘、权限。
 * 只有发现问题时才值得花 token。
 */
export async function scanHealth(options: { exec?: HealthExec; skipTests?: boolean } = {}): Promise<HealthReport> {
  const root = process.env.TIDEPOOL_ROOT ?? process.cwd();
  let loginPaused = false;
  try {
    await stat(`${root}/data/login-paused`);
    loginPaused = true;
  } catch {
    loginPaused = false;
  }
  const exec = options.exec ?? defaultExec;
  const checks: HealthCheck[] = [];

  if (options.skipTests !== true) {
    const tests = await exec('npm', ['test']);
    const stats = parseTestStats(`${tests.stdout}\n${tests.stderr}`);
    checks.push({
      name: 'tests',
      ok: stats.fail === 0 && stats.pass > 0,
      detail: `${stats.pass} 通过 / ${stats.fail} 失败`,
    });
  }

  for (const service of ['tidepool', 'tidepool-dashboard']) {
    const state = await exec('systemctl', ['is-active', service]);
    const active = state.stdout.trim() === 'active';
    checks.push({
      name: `service:${service}`,
      ok: active || (service === 'tidepool' && loginPaused),
      detail: active ? 'active' : loginPaused ? 'paused' : state.stdout.trim() || 'unknown',
    });
  }

  // 仪表盘绑定必须是配置里那个地址：之前被改成 127.0.0.1 导致 Tailscale 访问不到
  const dashEnv = await exec('systemctl', ['show', 'tidepool-dashboard', '-p', 'Environment']);
  const bind = /TIDEPOOL_DASHBOARD_BIND=([0-9.]+)/.exec(dashEnv.stdout)?.[1] ?? '127.0.0.1';
  const listens = await exec('ss', ['-ltn']);
  const bindOk = listens.stdout.includes(`${bind}:8090`);
  checks.push({
    name: 'dashboard-bind',
    ok: bindOk,
    detail: `${bind}:8090 ${bindOk ? 'listening' : 'missing'}`,
  });

  // DSH 可能只跑远程实例（手机用），因此两个里有一个 active 就算健康
  const dshLocal = await exec('systemctl', ['is-active', 'dsh-web']);
  const dshRemote = await exec('systemctl', ['is-active', 'dsh-remote']);
  const dshActive =
    dshLocal.stdout.trim() === 'active' ? 'dsh-web' : dshRemote.stdout.trim() === 'active' ? 'dsh-remote' : '';
  checks.push({
    name: 'service:dsh',
    ok: dshActive.length > 0,
    detail: dshActive.length > 0 ? dshActive : 'none active',
  });

  const napcat = await exec('sudo', ['-n', 'docker', 'ps', '--filter', 'name=napcat', '--format', '{{.Status}}']);
  checks.push({
    name: 'napcat',
    ok: napcat.stdout.trim().length > 0 || loginPaused,
    detail: napcat.stdout.trim().length > 0 ? napcat.stdout.trim() : loginPaused ? 'paused' : 'not running',
  });

  // 看监听而不是看某一刻的 ESTABLISHED：掉线重连的瞬间不该判失败
  const sockets = await exec('ss', ['-ltn']);
  const listening = sockets.stdout.split('\n').some((line) => line.includes(':3001'));
  checks.push({
    name: 'onebot:3001',
    ok: listening || loginPaused,
    detail: listening ? 'listening' : loginPaused ? 'paused' : 'not listening',
  });

  let auditFailures = 0;
  try {
    const raw = await readFile(`${process.env.TIDEPOOL_ROOT ?? process.cwd()}/data/audit.jsonl`, 'utf8');
    const cutoff = Date.now() - 24 * 3_600_000;
    auditFailures = raw
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .filter((line) => {
        try {
          const entry = JSON.parse(line) as { at?: string; ok?: boolean };
          return entry.ok === false && entry.at !== undefined && Date.parse(entry.at) >= cutoff;
        } catch {
          return false;
        }
      }).length;
  } catch {
    auditFailures = 0;
  }
  checks.push({ name: 'audit:failures24h', ok: auditFailures < 3, detail: String(auditFailures) });

  const disk = await exec('df', ['-P', '/']);
  const diskLine = disk.stdout.trim().split('\n').at(-1) ?? '';
  const usePercent = Number(/(\d+)%/.exec(diskLine)?.[1] ?? 0);
  checks.push({ name: 'disk', ok: usePercent < 90, detail: `${usePercent}%` });

  const clock = await exec('timedatectl', ['show', '-p', 'NTPSynchronized']);
  checks.push({
    name: 'clock',
    ok: clock.stdout.includes('yes'),
    detail: clock.stdout.trim() || 'unknown',
  });

  const failed = await exec('systemctl', ['--failed', '--no-legend', '--no-pager']);
  const failedCount = failed.stdout.split('\n').filter((line) => line.trim().length > 0).length;
  checks.push({ name: 'units-failed', ok: failedCount === 0, detail: String(failedCount) });


  let permissionsOk = true;
  let queuePending = 0;
  for (const name of ['defer.jsonl', 'late.jsonl', 'intents.jsonl']) {
    try {
      const raw = await readFile(`${root}/data/${name}`, 'utf8');
      queuePending += raw
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .filter((line) => {
          try {
            return (JSON.parse(line) as { status?: string }).status === 'pending';
          } catch {
            return false;
          }
        }).length;
    } catch {
      // 没有队列文件就是 0
    }
  }
  checks.push({ name: 'queues', ok: queuePending < 20, detail: `${queuePending} pending` });
  const required = [`${root}/.env`, `${root}/config/tidepool.json`];
  const optional = [
    `${root}/data/memory.json`,
    `${root}/data/dev-inbox.jsonl`,
    `${root}/data/audit.jsonl`,
    `${root}/data/events.jsonl`,
    `${root}/data/stickers.json`,
    `${root}/data/proposals.jsonl`,
    `${root}/data/interests.json`,
    `${root}/data/curiosity-state.json`,
  ];
  const loose: string[] = [];
  for (const file of required) {
    try {
      const info = await stat(file);
      if ((info.mode & 0o077) !== 0) loose.push(file);
    } catch {
      loose.push(`${file}(missing)`);
    }
  }
  for (const file of optional) {
    try {
      const info = await stat(file);
      if ((info.mode & 0o077) !== 0) loose.push(file);
    } catch {
      // 可选文件不存在不算失败
    }
  }
  checks.push({
    name: 'secrets-mode',
    ok: loose.length === 0,
    detail: loose.length === 0 ? '600' : `too open: ${loose.slice(0, 3).join(', ')}`,
  });

  return {
    at: new Date().toISOString(),
    ok: checks.every((check) => check.ok),
    checks,
  };
}
