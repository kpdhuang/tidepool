import { wsEndpoint, type WsTarget } from './endpoint.js';

/**
 * 真正验一次 OneBot 桥：连上 WS、发 get_login_info、等回包。
 *
 * 只看端口 listen 是不够的——NapCat 进程活着但 QQ 会话挂了、或 WS 一直拒连时，
 * 端口照样在听，消息却收不到也发不出去（2026-12-09 晚上就因此哑了 9 个多小时）。
 */
export function probeOneBot(target: WsTarget, timeoutMs = 4_000): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let socket: WebSocket | undefined;
    const timer = setTimeout(() => done(false), timeoutMs);
    function done(ok: boolean): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // 已经关了
      }
      resolve(ok);
    }

    try {
      socket = new WebSocket(wsEndpoint(target));
    } catch {
      done(false);
      return;
    }

    socket.addEventListener('open', () => {
      try {
        socket?.send(JSON.stringify({ action: 'get_login_info', echo: 'tidepool-probe' }));
      } catch {
        done(false);
      }
    });
    socket.addEventListener('message', (event) => {
      try {
        const payload = JSON.parse(String((event as { data?: unknown }).data)) as {
          echo?: unknown;
          status?: unknown;
          retcode?: unknown;
        };
        if (payload.echo === 'tidepool-probe' && (payload.status === 'ok' || payload.retcode === 0)) done(true);
      } catch {
        // 非 JSON 帧忽略
      }
    });
    socket.addEventListener('error', () => done(false));
    socket.addEventListener('close', () => done(false));
  });
}
