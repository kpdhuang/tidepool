import { readFile, stat } from 'node:fs/promises';
import { defaultExec, type DashboardDeps } from './collect.js';

type Status = 'ok' | 'error' | 'unknown' | 'paused';
const unknown = (): { status: Status; at?: string } => ({ status: 'unknown' });
const jobs = ['qq-watchdog', 'research', 'maintenance', 'proactive', 'remind'] as const;

function recent(value: unknown, now: number, maxAge: number): string | undefined {
  if (typeof value !== 'string') return;
  const at = Date.parse(value);
  if (at <= now && now - at <= maxAge) return new Date(at).toISOString();
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
}

export async function collectOperationalHealth(deps: DashboardDeps = {}) {
  const root = deps.root ?? process.cwd();
  const now = (deps.now?.() ?? new Date()).getTime();
  const exec = deps.exec ?? defaultExec;
  const run = async (file: string, args: string[]) => {
    try { return (await exec(file, args)).stdout; } catch { return ''; }
  };
  const unit = async (name: string) => {
    const raw = await run('systemctl', ['show', '--no-pager', '-p', 'LoadState', '-p', 'ActiveState', '-p', 'Result', '-p', 'ExecMainExitTimestampMonotonic', name]);
    const get = (key: string) => raw.split('\n').find(line => line.startsWith(`${key}=`))?.slice(key.length + 1);
    const state = get('ActiveState');
    const result = get('Result');
    const loaded = get('LoadState') === 'loaded';
    const active: Status = !loaded ? 'unknown' : state === 'active' ? 'ok' : state === 'failed' || state === 'inactive' ? 'error' : 'unknown';
    const lastRun: Status = loaded && result && Number(get('ExecMainExitTimestampMonotonic')) > 0 ? result === 'success' ? 'ok' : 'error' : 'unknown';
    return { active, lastRun };
  };
  const [bridge, traces, local, remote, remoteEvents, page, jobStates] = await Promise.all([
    (async () => {
      const paused = await stat(`${root}/data/login-paused`).then(() => true, () => false);
      if (paused) return { status: 'paused' as const };
      try {
        const path = `${root}/data/reports/health-latest.json`;
        if ((await stat(path)).size > 65536) return unknown();
        const report = object(JSON.parse(await readFile(path, 'utf8')));
        const at = recent(report.at, now, 15 * 60_000);
        if (!at || !Array.isArray(report.checks)) return unknown();
        const check = report.checks.map(object).find(row => row.name === 'onebot');
        if (check?.ok === true && ['handshake ok', 'handshake ok（重试后）'].includes(String(check.detail))) return { status: 'ok' as const, at };
        if (check?.ok === false && typeof check.detail === 'string' && (check.detail === 'handshake failed' || check.detail.startsWith('handshake error:'))) return { status: 'error' as const, at };
      } catch { /* No usable report. */ }
      return unknown();
    })(),
    run('journalctl', ['-u', 'tidepool.service', '-o', 'cat', '--no-pager', '-n', '500']),
    unit('ttyd-terminal.service'),
    unit('tidepool-remote-terminal.service'),
    run('journalctl', ['-u', 'tidepool-remote-terminal.service', '-o', 'json', '--no-pager', '-n', '100']),
    (async (): Promise<Status> => {
      const port = process.env.TIDEPOOL_TERM_PORT ?? '7681';
      if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) return 'unknown';
      try {
        const res = await (deps.fetchImpl ?? fetch)(`http://127.0.0.1:${port}/`, { redirect: 'manual', signal: AbortSignal.timeout(1500) });
        void res.body?.cancel().catch(() => {});
        return res.ok ? 'ok' : 'error';
      } catch { return 'error'; }
    })(),
    Promise.all(jobs.map(async name => {
      const [timer, service] = await Promise.all([unit(`tidepool-${name}.timer`), unit(`tidepool-${name}.service`)]);
      return { name, schedule: timer.active, lastRun: service.lastRun };
    })),
  ]);
  const rows = traces.split('\n').flatMap(line => {
    try { return [object(JSON.parse(line))]; } catch { return []; }
  });
  function latest(...events: string[]) {
    const result = unknown();
    for (const row of rows) {
      if (row.v !== 1 || typeof row.event !== 'string' || !events.includes(row.event)) continue;
      if (row.status !== 'ok' && row.status !== 'error') continue;
      const at = recent(row.at, now, 24 * 60 * 60_000);
      if (at && (!result.at || at >= result.at)) Object.assign(result, { status: row.status, at });
    }
    return result;
  }
  const remoteClient = unknown();
  for (const line of remoteEvents.split('\n')) {
    try {
      const entry = object(JSON.parse(line));
      if (typeof entry.MESSAGE !== 'string') continue;
      const row = object(JSON.parse(entry.MESSAGE));
      if (row.event !== 'terminal.ws' || row.result !== 'connected') continue;
      const time = Number(entry.__REALTIME_TIMESTAMP) / 1000;
      if (!Number.isFinite(time) || time > now || now - time > 24 * 60 * 60_000) continue;
      const at = new Date(time).toISOString();
      if (!remoteClient.at || at >= remoteClient.at) Object.assign(remoteClient, { status: 'ok', at });
    } catch { /* Ignore non-telemetry messages. */ }
  }
  return {
    generatedAt: new Date(now).toISOString(),
    qq: { bridge, receive: latest('qq.receive') },
    model: latest('model.usage', 'qq.model'),
    send: latest('qq.send'),
    jobs: jobStates,
    terminal: {
      local: { process: local.active, page, client: 'unknown' as const },
      remote: { process: remote.active, client: remoteClient },
    },
  };
}
