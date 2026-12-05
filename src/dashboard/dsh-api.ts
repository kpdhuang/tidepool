import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ExecFn } from './collect.js';
import { defaultExec } from './collect.js';
import { json } from './http.js';

/** DSH 会话切换/地址查询，单独一个模块，避免主 server 继续膨胀。 */
export function handleDshApi(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: { exec?: ExecFn },
): boolean {
  const exec = deps.exec ?? defaultExec;

  if (request.method === 'POST' && url.pathname === '/api/dsh/detach-local') {
    if (request.headers['x-requested-with'] !== 'tidepool-dsh') {
      json(response, 403, { ok: false, error: 'forbidden' });
      return true;
    }
    exec('pkill', ['-f', 'dsh web --host 127\\.0\\.0\\.1 --port 0'])
      .then(() => json(response, 200, { ok: true }))
      .catch(() => json(response, 200, { ok: true }));
    return true;
  }

  if (request.method !== 'GET' || url.pathname !== '/api/dsh/url') return false;

  Promise.all([
    exec('journalctl', ['-u', 'dsh-web', '-n', '5000', '--no-pager']),
    exec('journalctl', ['-u', 'dsh-remote', '-n', '5000', '--no-pager']),
    exec('systemctl', ['is-active', 'dsh-web']).catch(() => ({ stdout: 'inactive', stderr: '' })),
  ])
    .then(([local, remote, localState]) => {
      const localActive = localState.stdout.trim() === 'active';
      const localMatch = [...local.stdout.matchAll(/http:\/\/127\.0\.0\.1:(\d+)\/\?token=([\w-]+)/g)].at(-1);
      const remoteMatch = [...remote.stdout.matchAll(/http:\/\/[0-9.]+:(\d+)\/\?token=([\w-]+)/g)].at(-1);
      if ((!localActive || localMatch === undefined) && remoteMatch === undefined) {
        json(response, 404, { ok: false, error: 'dsh url not found' });
        return;
      }
      json(response, 200, {
        ok: true,
        url: localActive ? localMatch?.[0] ?? null : null,
        remoteUrl: remoteMatch === undefined ? null : `http://tailnet.example.ts.net:${remoteMatch[1]}/?token=${remoteMatch[2]}`,
      });
    })
    .catch((error: unknown) => json(response, 500, { ok: false, error: String(error) }));
  return true;
}
