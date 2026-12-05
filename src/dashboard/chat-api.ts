import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { localChat } from './local-chat.js';
import { json, readBody } from './http.js';
import { allowChat, panelToken } from './security.js';

export interface ChatApiDeps {
  root: string;
  agentUrl?: string;
  qq?: { appendLocal?(text: string): void };
}

/** 本地试聊 + 面板消息注入，和仪表盘只读数据分开。 */
export function handleChatApi(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: ChatApiDeps,
): boolean {
  if (request.method === 'GET' && url.pathname === '/api/local-chat/history') {
    readFile(join(deps.root, 'data', 'local-chat.json'), 'utf8')
      .then((raw) => {
        const lines = JSON.parse(raw) as Array<{ at?: number; text?: string; self?: boolean; who?: string }>;
        json(response, 200, {
          ok: true,
          items: lines.slice(-40).map((line) => ({
            at: line.at ?? 0,
            from: line.self === true || line.who === undefined ? 'fish' : 'owner',
            text: line.text ?? '',
          })),
        });
      })
      .catch(() => json(response, 200, { ok: true, items: [] }));
    return true;
  }

  if (request.method === 'POST' && url.pathname === '/api/local-chat') {
    if (request.headers['x-requested-with'] !== 'tidepool-local-chat') {
      json(response, 403, { ok: false, error: 'forbidden' });
      return true;
    }
    readBody(request, 8 * 1024)
      .then(async (raw) => {
        const body = JSON.parse(raw) as { text?: unknown };
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (text.length === 0 || text.length > 300) {
          json(response, 400, { ok: false, error: '消息长度不对' });
          return;
        }
        if (!allowChat(deps.root)) {
          json(response, 429, { ok: false, error: '发太快了，缓一下' });
          return;
        }
        const reply = await localChat(deps.root, text);
        json(response, 200, { ok: true, reply: reply.reply, costCny: reply.costCny });
      })
      .catch((error: unknown) => json(response, 502, { ok: false, error: String(error) }));
    return true;
  }

  if (request.method !== 'POST' || url.pathname !== '/api/chat') return false;

  readBody(request)
    .then(async (raw) => {
      let text = '';
      try {
        const body = JSON.parse(raw) as { text?: unknown };
        text = typeof body.text === 'string' ? body.text.trim() : '';
      } catch {
        json(response, 400, { ok: false, error: 'bad json' });
        return;
      }
      if (text.length === 0) {
        json(response, 400, { ok: false, error: '空消息' });
        return;
      }
      if (text.length > 300) {
        json(response, 400, { ok: false, error: '消息太长' });
        return;
      }
      if (!allowChat(deps.root)) {
        json(response, 429, { ok: false, error: '发太快了，缓一下' });
        return;
      }
      const agentUrl = deps.agentUrl ?? process.env.TIDEPOOL_AGENT_URL ?? 'http://127.0.0.1:3111/say';
      const token = await panelToken(deps.root);
      deps.qq?.appendLocal?.(text);
      console.log(`[panel] inject ${text.length} chars`);
      try {
        const reply = await fetch(agentUrl, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(token !== undefined ? { 'x-panel-token': token } : {}),
          },
          body: JSON.stringify({ text }),
          signal: AbortSignal.timeout(20_000),
        });
        if (!reply.ok) {
          json(response, 502, { ok: false, error: '她没接住这条消息' });
          return;
        }
        json(response, 200, { ok: true });
      } catch (error) {
        json(response, 502, { ok: false, error: '送不到她：' + String(error) });
      }
    })
    .catch((error: unknown) => json(response, 400, { ok: false, error: String(error) }));
  return true;
}
