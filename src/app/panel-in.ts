import { createServer, type Server } from 'node:http';

export interface PanelInOptions {
  /** 必须和请求头 x-panel-token 一致 */
  token: string;
  /** 收到一条「主人私聊」时调用；空文本不会进来 */
  onMessage: (text: string) => void;
  /** 请求体上限，默认 4KB */
  maxBytes?: number;
}

function json(status: number, body: unknown): { status: number; payload: string } {
  return { status, payload: JSON.stringify(body) };
}

/**
 * 面板注入口（默认 3111，仅本机）：把网页上发的一句话当成「主人私聊」扔给 Agent。
 * 只认 POST /say + 正确 token；不认识的路径 404，token 不对 401。
 */
export function createPanelInServer(options: PanelInOptions): Server {
  const maxBytes = options.maxBytes ?? 4096;

  return createServer((request, response) => {
    const reply = (status: number, body: unknown): void => {
      const { payload } = json(status, body);
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(payload);
    };

    if (request.method !== 'POST' || request.url !== '/say') {
      reply(404, { error: 'not found' });
      return;
    }
    const supplied = request.headers['x-panel-token'];
    if (typeof supplied !== 'string' || supplied !== options.token) {
      reply(401, { ok: false, error: 'unauthorized' });
      return;
    }

    let size = 0;
    let overflow = false;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      if (overflow) return;
      size += chunk.length;
      if (size > maxBytes) {
        // 超限就不收了，但等请求体读完再回 413——提前回包会让客户端偶发收到连接重置。
        overflow = true;
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (overflow) {
        reply(413, { ok: false, error: 'too large' });
        return;
      }
      let text = '';
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
          text?: unknown;
        };
        text = typeof body.text === 'string' ? body.text.trim() : '';
      } catch {
        reply(400, { ok: false, error: 'bad json' });
        return;
      }
      if (text.length === 0) {
        reply(400, { ok: false, error: 'empty' });
        return;
      }
      options.onMessage(text);
      reply(202, { ok: true });
    });
  });
}
