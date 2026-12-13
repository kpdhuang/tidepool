import { Agent } from './agent.js';
import { JsonlOutcomeStore, ReplyOutcomeTracker } from './reply-outcome.js';
import { OpsHandler } from './ops.js';
import { BodyClient } from './body-client.js';
import type { Runtime } from './bootstrap.js';
import type { TidepoolConfig } from '../config.js';
import type { TransportPort } from '../ports/transport.js';
import type { Glossary } from './glossary.js';
import type { StickerPipeline } from '../stickers/pipeline.js';
import type { BilibiliReader } from '../adapters/bilibili/reader.js';
import type { BilibiliBridge } from '../adapters/bilibili/bridge.js';
import type { LocalAsr } from '../adapters/asr/local.js';
import type { SpeakerService } from '../adapters/speaker/piper.js';
import type { RecentStore } from './recent-store.js';
import type { MemoryRouter } from './memory-router.js';
import type { SendGovernor } from './send-governor.js';
import type { DeferQueue } from './defer-queue.js';
import type { IntentStore } from './intents.js';
import type { RelationStore } from './relations.js';
import type { SilenceOutcomeTracker } from './silence-outcome.js';
import type { WebSearchPort } from '../ports/web-search.js';
import type { ImageSearchPort } from '../ports/image-search.js';
import type { DataPaths } from './paths.js';
import type { AutonomyRunner } from '../autonomy/runtime.js';
import type { VisionPort } from '../ports/vision.js';

export interface AssembleOptions {
  config: TidepoolConfig;
  runtime: Runtime;
  transport: TransportPort;
  vision: VisionPort | undefined;
  asr: LocalAsr;
  speaker: SpeakerService;
  stickers: StickerPipeline | undefined;
  bilibili: BilibiliReader;
  bilibiliBridge: BilibiliBridge;
  autonomy: AutonomyRunner;
  recentStore: RecentStore;
  groupMemory: MemoryRouter;
  governor: SendGovernor;
  deferQueue: DeferQueue;
  intents: IntentStore;
  relations: RelationStore;
  silenceOutcomes: SilenceOutcomeTracker;
  webSearch: WebSearchPort;
  imageSearch?: ImageSearchPort;
  paths: DataPaths;
  glossary: Glossary;
}

/**
 * 装配 Agent：main 只负责建服务，这里的依赖关系集中一处，
 * 设备/测试入口也能复用同一套装配。
 */
export function assembleAgent(options: AssembleOptions): Agent {
  const { config, runtime, transport, glossary, stickers, speaker, bilibiliBridge } = options;
  const body = new BodyClient();

  const ops = new OpsHandler({
    storage: runtime.storage,
    glossary,
    eventsPath: config.eventsPath,
    inboxPath: config.paths.inbox,
    auditPath: config.paths.audit,
    proposalsPath: config.paths.proposals,
    interestsPath: config.paths.interests,
    remindersPath: config.paths.reminders,
    initiative: config.initiative,
    intentsPath: options.paths.intents,
    silenceOutcomesPath: options.paths.silenceOutcomes,
    netIface: config.net.interface,
    netProbeUrl: config.net.probeUrl,
    dailyCostCny: config.policy.dailyCostCny,
    clock: runtime.clock,
    search: options.webSearch,
    bilibiliBridge,
    speaker,
    stickers,
    saveAsset: async (data: Buffer, mime: string) =>
      (await import('../dashboard/asset-store.js')).saveOwnedImage(process.cwd(), data, mime).then(
        (asset) => asset !== null,
      ),
  });

  return new Agent({
    transport,
    models: runtime.models,
    storage: runtime.storage,
    clock: runtime.clock,
    identity: { ownerIds: config.ownerIds, adminIds: config.adminIds },
    policy: runtime.policy,
    ...(runtime.router !== undefined ? { router: runtime.router } : {}),
    needLevel: runtime.needLevel,
    ...(config.routing !== undefined ? { routing: config.routing } : {}),
    context: runtime.context,
    ops,
    body,
    humanize: true,
    governor: options.governor,
    schedule: config.schedule,
    deferQueue: options.deferQueue,
    intents: options.intents,
    relations: options.relations,
    silenceOutcomes: options.silenceOutcomes,
    webSearch: options.webSearch,
    ...(options.imageSearch !== undefined ? { imageSearch: options.imageSearch } : {}),
    wakeQuietMinutes: config.schedule.wakeQuietMinutes,
    paths: options.paths,
    events: runtime.events,
    outcomes: new ReplyOutcomeTracker({
      clock: runtime.clock,
      sink: new JsonlOutcomeStore(options.paths.outcomes),
    }),
    ...(options.vision !== undefined ? { vision: options.vision } : {}),
    asr: options.asr,
    speaker: options.speaker,
    stickers: options.stickers,
    bilibili: options.bilibili,
    recentStore: options.recentStore,
    groupMemory: options.groupMemory,
    recent: {
      limit: config.context.recentLimit,
      ttlMs: config.context.recentTtlMinutes * 60_000,
    },
    knownGroups: config.policy.allowedGroups ?? [],
    onOwnerText: async (text) => {
      const { noteCuriosityReaction } = await import('../interest/reaction.js');
      await noteCuriosityReaction(text);
    },
    botId: config.policy.botId,
    aliases: config.policy.aliases,
    autonomy: options.autonomy,
  });
}
