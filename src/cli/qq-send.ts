import { dirname, join } from 'node:path';
import { wsEndpoint, type WsTarget } from '../adapters/onebot/endpoint.js';
import { RecentStore } from '../app/recent-store.js';

/** 兼容旧名字：发消息复用主连接同一套 endpoint 拼接。 */
export type TransportTarget = WsTarget;
export { wsEndpoint };

/** 用 OneBot WebSocket 给主人发一条私聊，返回 retcode。 */
async function sendPrivateRaw(target: TransportTarget, userId: string, text: string): Promise<number> {
  return new Promise((resolve) => {
    const socket = new WebSocket(wsEndpoint(target));
    const timer = setTimeout(() => {
      socket.close();
      console.warn('[qq-send] 发送超时（QQ 桥可能不在线）');
      resolve(-1);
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
      console.warn('[qq-send] OneBot 连接失败（QQ 桥可能不在线）');
      resolve(-1);
    });
    socket.addEventListener('close', () => {
      clearTimeout(timer);
      // 没等到回包就被关掉：当作发送失败，而不是让定时任务崩掉
      resolve(-1);
    });
  });
}


/** 轻量探测：QQ 桥是否在线（收到任意 OneBot 事件、或连接稳定 1.5 秒）。 */
export function probeQq(target: TransportTarget, timeoutMs = 3_500): Promise<boolean> {
  return new Promise((resolve) => {
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsEndpoint(target));
    } catch {
      resolve(false);
      return;
    }
    let settled = false;
    const done = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // 忽略
      }
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    socket.addEventListener('message', () => done(true));
    socket.addEventListener('error', () => done(false));
    socket.addEventListener('close', () => done(false));
  });
}

/**
 * 短期上下文存储：limit / ttl 必须和 agent 用的那份一致，
 * 否则这里 merge 一次就会按更短的 TTL 把还该留着的话清掉。
 */
async function recentStore(): Promise<RecentStore> {
  try {
    const { loadConfig } = await import('../config.js');
    const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');
    return new RecentStore({
      dir: process.env.TIDEPOOL_RECENT_DIR ?? join(dirname(config.storagePath), 'recent'),
      limit: config.context.recentLimit,
      ttlMs: config.context.recentTtlMinutes * 60_000,
    });
  } catch {
    return new RecentStore({
      dir: process.env.TIDEPOOL_RECENT_DIR ?? join(dirname(process.env.TIDEPOOL_MEMORY_PATH ?? 'data/memory.json'), 'recent'),
    });
  }
}

/**
 * 跨进程发送锁：agent 和定时任务同一时刻只发一条。
 *
 * 所有定时任务（主动搭话 / B 站推送 / 开发转交 / 早报……）都从这里发，
 * 所以「她说过的话」统一在这里回填短期上下文——不然下一轮她根本不知道
 * 自己刚发过什么，主人一回「这是啥」就接不上。
 */
export async function sendPrivate(target: TransportTarget, userId: string, text: string): Promise<number> {
  const { withFileLock } = await import('../core/file-lock.js');
  const code = await withFileLock('data/send.lock', () => sendPrivateRaw(target, userId, text));
  if (code === 0) {
    await (await recentStore())
      .merge(userId, [{ at: Date.now(), text, self: true }])
      .catch(() => undefined);
  }
  return code;
}
