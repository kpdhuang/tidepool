import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ExecFn } from './collect.js';
import { defaultExec } from './collect.js';
import { json } from './http.js';

/** tailscale serve 暴露给 tailnet 的 HTTPS 端口，默认 8443。 */
const DEFAULT_REMOTE_PORT = '8443';

/** 从 `tailscale status --json` 里取本机 MagicDNS 名字；取不到就返回 null。 */
function tailnetHostOf(text: string): string | null {
  try {
    const parsed = JSON.parse(text) as { Self?: { DNSName?: unknown } };
    const name = parsed.Self?.DNSName;
    if (typeof name !== 'string' || name === '') return null;
    return name.replace(/\.$/, '');
  } catch {
    return null;
  }
}

/**
 * DSH 地址查询。
 *
 * 只查询、不切换：同一时间只应该有一个 `dsh web`，否则两个进程会抢同一个
 * `session.lock`（flock），后打开的那个看到「当前会话已被占用」。所以这里
 * 不再 pkill 另一边的实例，两个入口都指向同一个进程。
 *
 * 手机入口固定走 tailscale serve 的 HTTPS 端口，并复用同一个进程的 token：
 * 曾经读 `dsh-remote` 的 journal 拼地址，但那个服务停掉以后旧日志还在，
 * 面板会一直把手机指到已经关掉的 39350 端口。
 */
export function handleDshApi(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: { exec?: ExecFn },
): boolean {
  const exec = deps.exec ?? defaultExec;
  if (request.method !== 'GET' || url.pathname !== '/api/dsh/url') return false;

  const remotePort = process.env.TIDEPOOL_DSH_REMOTE_PORT ?? DEFAULT_REMOTE_PORT;

  Promise.all([
    exec('journalctl', ['-u', 'dsh-web', '-n', '5000', '--no-pager']),
    exec('systemctl', ['is-active', 'dsh-web']).catch(() => ({ stdout: 'inactive', stderr: '' })),
    exec('tailscale', ['status', '--json']).catch(() => ({ stdout: '', stderr: '' })),
  ])
    .then(([local, localState, tailnet]) => {
      const localActive = localState.stdout.trim() === 'active';
      const localMatch = [...local.stdout.matchAll(/http:\/\/127\.0\.0\.1:(\d+)\/\?token=([\w-]+)/g)].at(-1);
      const host = tailnetHostOf(tailnet.stdout);

      const port = localMatch?.[1];
      const token = localMatch?.[2];
      if (!localActive || port === undefined || token === undefined) {
        json(response, 404, { ok: false, error: 'dsh url not found' });
        return;
      }
      json(response, 200, {
        ok: true,
        url: `http://127.0.0.1:${port}/?token=${token}`,
        remoteUrl: host === null ? null : `https://${host}:${remotePort}/?token=${token}`,
      });
    })
    .catch((error: unknown) => json(response, 500, { ok: false, error: String(error) }));
  return true;
}
