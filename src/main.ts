import { assembleAgent } from './app/assemble.js';
import { JsonStorage } from './adapters/storage-json.js';
import { bootstrap } from './app/bootstrap.js';
import { createPanelInServer } from './app/panel-in.js';
import { loadPanelToken } from './app/panel-token.js';
import { createVision } from './composition/vision.js';
import { StickerStore } from './stickers/store.js';
import { HeuristicTagger } from './stickers/tagger.js';
import { StickerPipeline } from './stickers/pipeline.js';
import { BilibiliReader } from './adapters/bilibili/reader.js';
import { BilibiliBridge } from './adapters/bilibili/bridge.js';
import { LocalAsr } from './adapters/asr/local.js';
import { SpeakerService } from './adapters/speaker/piper.js';
import { buildTransports } from './adapters/transport-factory.js';
import { Presence, riskPaused } from './app/presence.js';
import { dirname, join } from 'node:path';
import { acquireInstanceLock } from './app/instance-lock.js';
import { createAutonomyRunner, personaText } from './autonomy/runtime.js';
import { Glossary } from './app/glossary.js';
import { MemoryRouter } from './app/memory-router.js';
import { loadConfig } from './config.js';
import { readFile } from 'node:fs/promises';
import { dayKey } from './core/time.js';


async function todaySpentFromEvents(path: string): Promise<number> {
  try {
    const raw = await readFile(path, 'utf8');
    const today = dayKey(new Date());
    let total = 0;
    for (const line of raw.split('\n')) {
      if (line.trim().length === 0) continue;
      try {
        const event = JSON.parse(line) as { type?: string; at?: string; costCny?: number };
        if (event.type === 'turn' && event.at !== undefined && dayKey(new Date(event.at)) === today) {
          total += event.costCny ?? 0;
        }
      } catch {
        // 跳过坏行
      }
    }
    return total;
  } catch {
    return 0;
  }
}

// 兜底：任何没接住的后台 Promise 都不该把整个 QQ 机器人带走。
// 线上真实事故是 scheduler 里的一个网络超时把进程打崩（fetch ETIMEDOUT），
// 重启期间消息全丢。这里只记一行摘要，具体失败仍由各自链路记录。
process.on('unhandledRejection', (reason) => {
  const detail = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
  console.error(`[tidepool] 未处理的 Promise 拒绝（进程继续）: ${detail.slice(0, 300)}`);
});
process.on('uncaughtException', (error) => {
  console.error(`[tidepool] 未捕获异常（进程继续）: ${error.name}: ${error.message}`.slice(0, 300));
});

const configPath = process.argv[2] ?? process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json';
const config = await loadConfig(configPath);

// 单实例：两个进程同时连 NapCat，群里每条消息都会回两遍
const lock = await acquireInstanceLock(join(dirname(config.storagePath), 'tidepool.pid'));
if (!lock.ok) {
  console.error(`[tidepool] 已经有实例在跑（pid ${lock.pid}），这次不启动，免得一条消息回两遍。`);
  process.exit(1);
}

const runtime = await bootstrap(config);
const { clock, persona, storage, recentStore, governor, deferQueue, intents, relations, silenceOutcomes, webSearch, imageSearch, paths } = runtime;

const transport = buildTransports({
  onebot: { url: config.transport.url, accessToken: config.transport.accessToken },
  channels: config.channels,
  log: (line) => console.log(`[${line}]`),
});

const autonomy = createAutonomyRunner(config, personaText(persona), { maxSteps: 8, maxCostCny: 0.05 });

const vision = createVision(config.vision, { visionApiKey: process.env.VISION_API_KEY });


const bilibili = new BilibiliReader();
const bilibiliBridge = new BilibiliBridge(config.bilibridge);
const asr = new LocalAsr(config.asr);
const speaker = new SpeakerService(config.speaker);
await speaker.init();

const glossary = new Glossary(config.paths.glossary);
await glossary.load();
const groupMemory = new MemoryRouter({
  global: storage,
  groupDir: config.paths.groupMemory,
  openStore: (file) => new JsonStorage(file),
});

const stickers = config.stickers.enabled
  ? new StickerPipeline({
      store: new StickerStore(config.stickers.storePath),
      tagger: new HeuristicTagger(),
      config: config.stickers,
      vision,
    })
  : undefined;

const agent = assembleAgent({
  config,
  runtime,
  transport,
  vision,
  asr,
  speaker,
  stickers,
  bilibili,
  bilibiliBridge,
  autonomy,
  recentStore,
  groupMemory,
  governor,
  deferQueue,
  intents,
  relations,
  silenceOutcomes,
  webSearch,
  imageSearch,
  paths,
  glossary,
});

agent.ledger.seedSpent(new Date(), await todaySpentFromEvents(config.eventsPath));

let presence: Presence | undefined;

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    // 退出必须有上限：agent.stop() 会 await scheduler.idle()，而在途的发送可能
    // 正卡在 governor 的 chat-gap 等待（最长 3 分钟）或分段延迟里。
    // 不设上限的话，SIGTERM 之后要等到 systemd 的 90 秒 SIGKILL，
    // 这期间新消息全丢、在途回复也丢。
    const hardExit = setTimeout(() => {
      console.error('[tidepool] 优雅退出超时（5s），强制退出');
      process.exit(0);
    }, 5_000);
    hardExit.unref();
    void Promise.allSettled([agent.stop(), presence?.stop() ?? Promise.resolve()]).finally(() => {
      clearTimeout(hardExit);
      void lock.release();
      process.exit(0);
    });
  });
}

await agent.start();
console.log(`[tidepool] started, transport=${config.transport.url}`);

// 在线状态跟随作息：隐身/离开/在线。切换失败不算致命，每分钟会重试一次。
presence = new Presence({
  clock,
  schedule: config.schedule,
  config: config.presence,
  paused: (now) => riskPaused(join(process.cwd(), 'data'), now),
  apply: async (status) => {
    if (transport.setOnlineStatus === undefined) throw new Error('传输层不支持在线状态');
    await transport.setOnlineStatus(status);
  },
  log: (line) => console.log(`[${line}]`),
});
presence.start();

// 面板注入入口：只监听本机，收到的是「主人私聊」，走正常回复链路。
const panelToken = await loadPanelToken();
const panelPort = Number(process.env.TIDEPOOL_PANEL_PORT ?? 3111);
const panelServer = createPanelInServer({
  token: panelToken,
  onMessage: (text) => {
    void agent.injectOwnerMessage(text);
  },
});
// 端口被占（比如手动又起了一份）不该把 QQ 机器人一起带走
panelServer.on('error', (error: NodeJS.ErrnoException) => {
  console.error(`[tidepool] 面板注入端口 ${panelPort} 起不来，QQ 继续跑:`, error.code ?? error.message);
});
panelServer.listen(panelPort, '127.0.0.1', () => {
  console.log(`[tidepool] panel-in http://127.0.0.1:${panelPort}/say`);
});
