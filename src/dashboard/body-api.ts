import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseBodyCommand } from '../app/body-parse.js';
import { json, readBody } from './http.js';
import type { BodyRuntime } from './body-runtime.js';

const RUNTIME_HINT = '身体未启用：给 dashboard 加环境变量 TIDEPOOL_BODY=mock（或 ws://host:port）';

export function handleBodyApi(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  runtime: BodyRuntime | undefined,
): boolean {
  if (!url.pathname.startsWith('/api/body/')) return false;
  if (runtime === undefined) {
    json(response, 503, { ok: false, error: RUNTIME_HINT });
    return true;
  }

  if (request.method === 'GET' && url.pathname === '/api/body/state') {
    json(response, 200, runtime.snapshot());
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/api/body/intent') {
    readBody(request, 4 * 1024)
      .then(async (raw) => {
        const body = JSON.parse(raw) as { text?: unknown; source?: unknown; confirmed?: unknown };
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const command = parseBodyCommand(text);
        if (command === null) {
          json(response, 400, { ok: false, error: '没听懂这句话' });
          return;
        }
        const source = body.source === 'agent' ? 'agent' : 'owner';
        const confirmed = body.confirmed === true || source === 'owner';
        const result = await runtime.send(command, { source, confirmed });
        json(response, 200, { ok: result.ok, command: result.command, ack: result.ack, why: result.why });
      })
      .catch((error: unknown) => json(response, 400, { ok: false, error: String(error) }));
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/api/body/command') {
    readBody(request, 2 * 1024)
      .then(async (raw) => {
        const body = JSON.parse(raw) as { type?: unknown };
        const type = body.type === 'estop' ? 'stop' : 'stop';
        const result = await runtime.send({ type, reason: 'api-command' }, { source: 'owner' });
        json(response, 200, { ok: result.ok, ack: result.ack });
      })
      .catch((error: unknown) => json(response, 400, { ok: false, error: String(error) }));
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/api/body/teleop') {
    readBody(request, 2 * 1024)
      .then(async (raw) => {
        const body = JSON.parse(raw) as { v?: unknown; w?: unknown; durationMs?: unknown };
        const v = Number(body.v ?? 0);
        const w = Number(body.w ?? 0);
        const durationMs = Number(body.durationMs ?? 300);
        if (!Number.isFinite(v) || !Number.isFinite(w) || !Number.isFinite(durationMs)) {
          json(response, 400, { ok: false, error: 'bad params' });
          return;
        }
        runtime.grantTeleop();
        const result = await runtime.send({ type: 'move', v, w, durationMs, reason: 'teleop' }, { source: 'teleop' });
        json(response, 200, { ok: result.ok, ack: result.ack, why: result.why });
      })
      .catch((error: unknown) => json(response, 400, { ok: false, error: String(error) }));
    return true;
  }

  return false;
}
