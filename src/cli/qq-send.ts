import { wsEndpoint, type WsTarget } from '../adapters/onebot/endpoint.js';

/** 兼容旧名字：发消息复用主连接同一套 endpoint 拼接。 */
export type TransportTarget = WsTarget;
export { wsEndpoint };

/** 用 OneBot WebSocket 给主人发一条私聊，返回 retcode。 */
export function sendPrivate(target: TransportTarget, userId: string, text: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsEndpoint(target));
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('发送超时'));
    }, 10_000);

    socket.addEventListener('open', () => {
      socket.send(
        JSON.stringify({
          action: 'send_private_msg',
          echo: 'tidepool-send',
          params: { user_id: Number(userId), message: text },
        }),
      );
    });
    socket.addEventListener('message', (event) => {
      try {
        const data = JSON.parse(String((event as { data?: unknown }).data)) as {
          echo?: string;
          retcode?: number;
        };
        if (data.echo !== 'tidepool-send') return;
        clearTimeout(timer);
        socket.close();
        resolve(data.retcode ?? -1);
      } catch {
        // 忽略非 JSON 帧
      }
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('OneBot 连接失败'));
    });
  });
}
