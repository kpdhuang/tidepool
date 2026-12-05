import { readFile } from 'node:fs/promises';
import { createDashboardServer } from '../dashboard/server.js';
import { QqFeed } from '../dashboard/qq-feed.js';
import { BodyRuntime } from '../dashboard/body-runtime.js';

const port = Number(process.env.TIDEPOOL_DASHBOARD_PORT ?? 8090);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`[dashboard] 端口非法: ${process.env.TIDEPOOL_DASHBOARD_PORT ?? ''}`);
  process.exit(1);
}

interface RawConfig {
  ownerIds?: string[];
  policy?: { botId?: string };
  transport?: { url?: string; accessToken?: string };
}

async function loadQqConfig(): Promise<{ ownerId: string; selfId?: string; token?: string }> {
  try {
    const raw = JSON.parse(await readFile('config/tidepool.json', 'utf8')) as RawConfig;
    return {
      ownerId: raw.ownerIds?.[0] ?? '',
      ...(raw.policy?.botId !== undefined ? { selfId: String(raw.policy.botId) } : {}),
      ...(raw.transport?.accessToken ? { token: raw.transport.accessToken } : {}),
    };
  } catch {
    return { ownerId: '' };
  }
}

const { ownerId, selfId, token } = await loadQqConfig();
const qq =
  ownerId.length > 0
    ? new QqFeed({
        ownerId,
        ...(selfId !== undefined ? { selfId } : {}),
        ...(token !== undefined ? { token } : {}),
        url: process.env.TIDEPOOL_QQ_WS ?? 'ws://127.0.0.1:3001',
        log: (message) => console.log(message),
      })
    : undefined;
qq?.start();

const bodyTarget = process.env.TIDEPOOL_BODY ?? 'none';
const body = bodyTarget === 'none'
  ? undefined
  : await BodyRuntime.connect(bodyTarget).catch((error: unknown) => {
      console.error('[dashboard] 身体连接失败:', error instanceof Error ? error.message : error);
      return undefined;
    });
if (body !== undefined) console.log(`[dashboard] 身体已连接（experimental）: ${bodyTarget}`);

const server = createDashboardServer({
  root: process.cwd(),
  ...(qq !== undefined ? { qq } : {}),
  ...(body !== undefined ? { body } : {}),
});

// 只监听本机回环：面板里有聊天/记忆元数据，不往局域网暴露。
const bind = process.env.TIDEPOOL_DASHBOARD_BIND ?? '127.0.0.1';
server.listen(port, bind, () => {
  console.log(`[dashboard] http://127.0.0.1:${port} （只读）`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    qq?.stop();
    server.close(() => process.exit(0));
    // kiosk 的 keep-alive 连接会让 close() 永远等下去，重启就卡死 90 秒
    server.closeAllConnections();
    setTimeout(() => process.exit(0), 2_000).unref();
  });
}
