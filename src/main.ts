import { Agent } from './app/agent.js';
import { bootstrap } from './app/bootstrap.js';
import { createPanelInServer } from './app/panel-in.js';
import { loadPanelToken } from './app/panel-token.js';
import { createVision } from './app/vision-factory.js';
import { OpsHandler } from './app/ops.js';
import { StickerStore } from './stickers/store.js';
import { HeuristicTagger } from './stickers/tagger.js';
import { StickerPipeline } from './stickers/pipeline.js';
import { BilibiliReader } from './adapters/bilibili/reader.js';
import { BilibiliBridge } from './adapters/bilibili/bridge.js';
import { LocalAsr } from './adapters/asr/local.js';
import { SpeakerService } from './adapters/speaker/piper.js';
import { OneBotTransport } from './adapters/onebot/transport.js';
import { dirname, join } from 'node:path';
import { acquireInstanceLock } from './app/instance-lock.js';
import { createAutonomyRunner, personaText } from './autonomy/runtime.js';
import { saveOwnedImage } from './dashboard/asset-store.js';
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

const configPath = process.argv[2] ?? process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json';
const config = await loadConfig(configPath);

// 单实例：两个进程同时连 NapCat，群里每条消息都会回两遍
const lock = await acquireInstanceLock(join(dirname(config.storagePath), 'tidepool.pid'));
if (!lock.ok) {
  console.error(`[tidepool] 已经有实例在跑（pid ${lock.pid}），这次不启动，免得一条消息回两遍。`);
  process.exit(1);
}

const { clock, persona, models, storage, events, policy, context, recentStore } =
  await bootstrap(config);

const transport = new OneBotTransport({
  url: config.transport.url,
  accessToken: config.transport.accessToken,
});

const autonomy = createAutonomyRunner(config, personaText(persona), { maxSteps: 8, maxCostCny: 0.05 });

const vision = createVision(config.vision, { visionApiKey: process.env.VISION_API_KEY });

import { noteCuriosityReaction } from './interest/reaction.js';

const bilibili = new BilibiliReader();
const bilibiliBridge = new BilibiliBridge(config.bilibridge);
const asr = new LocalAsr(config.asr);
const speaker = new SpeakerService(config.speaker);
await speaker.init();

const glossary = new Glossary(config.paths.glossary);
await glossary.load();
const groupMemory = new MemoryRouter({ global: storage, groupDir: config.paths.groupMemory });

const stickers = config.stickers.enabled
  ? new StickerPipeline({
      store: new StickerStore(config.stickers.storePath),
      tagger: new HeuristicTagger(),
      config: config.stickers,
      vision,
    })
  : undefined;

const agent = new Agent({
  transport,
  models,
  storage,
  clock,
  identity: { ownerIds: config.ownerIds, adminIds: config.adminIds },
  policy,
  context,
  ops: new OpsHandler({
    storage,
    glossary,
    eventsPath: config.eventsPath,
    inboxPath: config.paths.inbox,
    auditPath: config.paths.audit,
    proposalsPath: config.paths.proposals,
    interestsPath: config.paths.interests,
    remindersPath: config.paths.reminders,
    initiative: config.initiative,
    netIface: config.net.interface,
    netProbeUrl: config.net.probeUrl,
    dailyCostCny: config.policy.dailyCostCny,
    clock,
    bilibiliBridge,
    speaker,
    stickers,
    saveAsset: async (data: Buffer, mime: string) =>
      (await saveOwnedImage(process.cwd(), data, mime)) !== null,
  }),
  humanize: true,
  events,
  vision,
  asr,
  speaker,
  stickers,
  bilibili,
  recentStore,
  groupMemory,
  recent: {
    limit: config.context.recentLimit,
    ttlMs: config.context.recentTtlMinutes * 60_000,
  },
  knownGroups: config.policy.allowedGroups ?? [],
  onOwnerText: async (text) => { await noteCuriosityReaction(text); },
  botId: config.policy.botId,
  aliases: config.policy.aliases,
  autonomy,
});

agent.ledger.seedSpent(new Date(), await todaySpentFromEvents(config.eventsPath));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void agent.stop().finally(() => {
      void lock.release();
      process.exit(0);
    });
  });
}

await agent.start();
console.log(`[tidepool] started, transport=${config.transport.url}`);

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
