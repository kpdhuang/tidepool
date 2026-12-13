import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { probeOneBot } from '../adapters/onebot/probe.js';
import { inSleepWindow } from '../app/qq-watchdog.js';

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
export async function scanHealth(
  options: {
    exec?: HealthExec;
    skipTests?: boolean;
    /** 测试用：替换真实的 OneBot 握手探针 */
    onebotProbe?: (target: { url: string; accessToken?: string }, timeoutMs?: number) => Promise<boolean>;
  } = {},
): Promise<HealthReport> {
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

  // 只有一个 dsh web：本地 127.0.0.1:39349，tailnet 由 tailscale serve 反代到同一进程。
  const dsh = await exec('systemctl', ['is-active', 'dsh-web']);
  const dshActive = dsh.stdout.trim() === 'active' ? 'dsh-web' : '';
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
  // 网络状态：校园网 23:00–07:00 会断，这段时间 QQ 连不上是预期内的。
  const route = await exec('ip', ['route', 'show', 'default']);
  const iface = /dev (\S+)/.exec(route.stdout)?.[1];
  const link = iface === undefined ? { stdout: '' } : await exec('networkctl', ['status', iface, '--no-pager']);
  const networkOnline = /Online state:\s*online/.test(link.stdout);
  const sleepWindow = inSleepWindow(new Date(), process.env.SLEEP_START ?? '23:00', process.env.SLEEP_END ?? '07:00');
  checks.push({
    name: 'network',
    ok: networkOnline || sleepWindow,
    detail: networkOnline ? `${iface ?? 'iface'} online` : sleepWindow ? 'offline（夜间断网窗口，预期内）' : 'offline',
  });

  // 只查端口 listening 会漏掉「进程活着但桥挂了」：做一次真实握手。
  let onebotOk = false;
  let onebotDetail = 'handshake failed';
  if (loginPaused) {
    onebotDetail = 'paused';
  } else if (!networkOnline) {
    // 没网就别去握手了：等网络回来 NapCat 会自己重连
    onebotOk = sleepWindow;
    onebotDetail = sleepWindow ? 'skipped: 夜间断网窗口' : 'network offline';
  } else {
    try {
      const raw = JSON.parse(
        await readFile(`${root}/config/tidepool.json`, 'utf8'),
      ) as { transport?: { url?: string; accessToken?: string } };
      const target = { url: raw.transport?.url ?? 'ws://127.0.0.1:3001', ...(raw.transport?.accessToken !== undefined ? { accessToken: raw.transport.accessToken } : {}) };
      const probe = options.onebotProbe ?? probeOneBot;
      onebotOk = await probe(target, 4_000);
      onebotDetail = onebotOk ? 'handshake ok' : 'handshake failed';
      if (!onebotOk) {
        // NapCat 刚重启、或网络刚恢复时会短暂握不上手：等几秒再试一次再判红
        await new Promise((resolve) => setTimeout(resolve, 4_000));
        onebotOk = await probe(target, 4_000);
        onebotDetail = onebotOk ? 'handshake ok（重试后）' : 'handshake failed';
      }
    } catch (error) {
      onebotDetail = `handshake error: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  checks.push({
    name: 'onebot',
    ok: onebotOk || loginPaused,
    detail: onebotDetail,
  });

  // 看门狗重启多次仍连不上时会在 data/qq-bridge-stuck 留标记：需要人工扫码/排查
  try {
    const stuckRaw = await readFile(`${root}/data/qq-bridge-stuck`, 'utf8');
    const stuck = JSON.parse(stuckRaw) as { at?: string; note?: string };
    checks.push({
      name: 'qq-bridge',
      ok: false,
      detail: `需要人工：${stuck.note ?? 'NapCat 重启多次仍不可用'}（${stuck.at ?? ''}）`,
    });
  } catch {
    // 没标记就正常
  }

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
  if (clock.stdout.includes('yes')) {
    checks.push({ name: 'clock', ok: true, detail: clock.stdout.trim() });
  } else {
    // 校园网夜里断、NTP 可能还没重新同步，但时钟未必偏；用 HTTP Date 头核对真实偏差
    const skew = await httpClockSkewMs();
    const ok = skew !== undefined && Math.abs(skew) <= 5_000;
    checks.push({
      name: 'clock',
      ok,
      detail:
        skew === undefined
          ? `${clock.stdout.trim() || 'NTPSynchronized=no'}（无法联网核对）`
          : `${ok ? 'NTP 未标同步，但' : '时钟偏差'} ${skew}ms`,
    });
  }

  const failed = await exec('systemctl', ['--failed', '--no-legend', '--no-pager']);
  const failedCount = failed.stdout.split('\n').filter((line) => line.trim().length > 0).length;
  checks.push({ name: 'units-failed', ok: failedCount === 0, detail: String(failedCount) });


  let queuePending = 0;
  for (const name of ['defer.jsonl', 'intents.jsonl']) {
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

/** 用 HTTP Date 头对齐真实时间，返回本机相对网络的偏差（毫秒）；失败返回 undefined。 */
async function httpClockSkewMs(): Promise<number | undefined> {
  for (const url of ['http://connect.rom.miui.com/generate_204', 'https://www.baidu.com/']) {
    try {
      const startedAt = Date.now();
      const response = await fetch(url, {
        method: 'HEAD',
        signal: AbortSignal.timeout(3_000),
        headers: { 'user-agent': 'tidepool-health' },
      });
      const header = response.headers.get('date');
      if (header === null) continue;
      const serverAt = Date.parse(header);
      if (Number.isNaN(serverAt)) continue;
      const receivedAt = Date.now();
      const rtt = receivedAt - startedAt;
      return Math.round(serverAt + rtt / 2 - receivedAt);
    } catch {
      // 换下一个源
    }
  }
  return undefined;
}
