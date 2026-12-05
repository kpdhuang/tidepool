import type { IncomingMessage, ServerResponse } from 'node:http';
import { json, readBody } from './http.js';
import { readDeviceStatus, readDeviceToken, readRecentMessages, sayThroughAgent } from './device.js';

export interface DeviceApiDeps {
  root: string;
  now?: () => Date;
  fetchImpl?: typeof fetch;
}

/** ESP32 / 手机设备面板的 HTTP 接口，独立于仪表盘主体。 */
export function handleDeviceApi(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: DeviceApiDeps,
): boolean {
  if (request.method === 'GET' && url.pathname === '/api/device/panel') {
    Promise.all([readDeviceToken(deps.root), readDeviceStatus(deps.root), readRecentMessages(deps.root, 5)])
      .then(([token, status, messages]) => json(response, 200, { ok: true, token, status, messages }))
      .catch((error: unknown) => json(response, 500, { ok: false, error: String(error) }));
    return true;
  }

  if (!url.pathname.startsWith('/api/device/')) return false;

  readDeviceToken(deps.root)
    .then(async (token) => {
      const supplied = request.headers['x-device-token'] ?? url.searchParams.get('token');
      if (supplied !== token) {
        json(response, 401, { ok: false, error: 'bad token' });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/device/status') {
        json(response, 200, await readDeviceStatus(deps.root, deps.now?.().getTime() ?? Date.now()));
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/device/messages') {
        const limit = Number(url.searchParams.get('limit') ?? '5');
        json(response, 200, { items: await readRecentMessages(deps.root, Number.isFinite(limit) ? limit : 5) });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/device/say') {
        const raw = await readBody(request, 4 * 1024);
        let text = '';
        try {
          text = String((JSON.parse(raw) as { text?: unknown }).text ?? '').trim();
        } catch {
          json(response, 400, { ok: false, error: 'bad json' });
          return;
        }
        if (text.length === 0) {
          json(response, 400, { ok: false, error: 'empty' });
          return;
        }
        const result = await sayThroughAgent(deps.root, text, deps.fetchImpl ?? fetch);
        json(response, result.ok ? 202 : 502, result);
        return;
      }
      json(response, 404, { ok: false, error: 'not found' });
    })
    .catch((error: unknown) => json(response, 500, { ok: false, error: String(error) }));
  return true;
}
