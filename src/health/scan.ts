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

  for (const service of ['tidepool', 'dsh-web', 'wifi-prefer-hotspot']) {
    const state = await exec('systemctl', ['is-active', service]);
    checks.push({
      name: `service:${service}`,
      ok: state.stdout.trim() === 'active',
      detail: state.stdout.trim() || 'unknown',
    });
  }

  const napcat = await exec('sudo', ['-n', 'docker', 'ps', '--filter', 'name=napcat', '--format', '{{.Status}}']);
  checks.push({ name: 'napcat', ok: napcat.stdout.trim().length > 0, detail: napcat.stdout.trim() || 'not running' });

  const sockets = await exec('ss', ['-tn']);
  checks.push({
    name: 'onebot:3001',
    ok: sockets.stdout.split('\n').some((line) => line.includes(':3001')),
    detail: '3001 connection',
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

  let permissionsOk = true;
  const root = process.env.TIDEPOOL_ROOT ?? process.cwd();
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
  for (const file of required) {
    try {
      const info = await stat(file);
      if ((info.mode & 0o077) !== 0) permissionsOk = false;
    } catch {
      permissionsOk = false;
    }
  }
  for (const file of optional) {
    try {
      const info = await stat(file);
      if ((info.mode & 0o077) !== 0) permissionsOk = false;
    } catch {
      // 可选文件不存在不算失败
    }
  }
  checks.push({ name: 'secrets-mode', ok: permissionsOk, detail: permissionsOk ? '600' : 'too open' });

  return {
    at: new Date().toISOString(),
    ok: checks.every((check) => check.ok),
    checks,
  };
}
