import { dirname, join } from 'node:path';
import { loadConfig, type TidepoolConfig } from '../config.js';
import { OpenAIModel } from '../adapters/model-openai.js';
import { JsonStorage } from '../adapters/storage-json.js';
import type { ClockPort } from '../ports/clock.js';
import { PolicyEngine } from '../policy/engine.js';
import { loadPersonaFromDir } from '../persona/file-source.js';
import { GENERIC_PERSONA, type Persona } from '../persona/types.js';
import { DefaultContextBuilder } from './default-context.js';
import { EventStore } from './event-store.js';
import { ModelRegistry } from './model-registry.js';
import { RecentStore } from './recent-store.js';
import { SendGovernor } from './send-governor.js';
import { DeferQueue } from './defer-queue.js';
import { IntentStore } from './intents.js';
import { RelationStore } from './relations.js';
import { SilenceOutcomeTracker } from './silence-outcome.js';
import { BingSearch } from '../adapters/web-search.js';
import { dataPaths, type DataPaths } from './paths.js';
import { loadDotEnv } from './dotenv.js';

/** 装配结果：主进程和各 CLI 用同一套依赖，换实现只改 bootstrap。 */
export interface Runtime {
  config: TidepoolConfig;
  clock: ClockPort;
  persona: Persona;
  model: OpenAIModel;
  models: ModelRegistry;
  storage: JsonStorage;
  events: EventStore;
  policy: PolicyEngine;
  context: DefaultContextBuilder;
  recentStore: RecentStore;
  /** 下面这些运行态也由装配点建，CLI/主进程都用同一份 */
  governor: SendGovernor;
  deferQueue: DeferQueue;
  intents: IntentStore;
  relations: RelationStore;
  silenceOutcomes: SilenceOutcomeTracker;
  webSearch: BingSearch;
  paths: DataPaths;
}

/**
 * 唯一装配点：模型 / 存储 / 事件 / 策略 / 上下文 / 人格 / 短期记录都在这里建。
 * CLI 不要再自己 new 这些类——否则换供应商时得挨个文件改。
 */
export async function bootstrap(config: TidepoolConfig): Promise<Runtime> {
  const clock: ClockPort = { now: () => new Date() };
  const persona = config.personaDir ? await loadPersonaFromDir(config.personaDir) : GENERIC_PERSONA;
  const model = new OpenAIModel({
    baseUrl: config.model.baseUrl,
    model: config.model.model,
    apiKey: config.model.apiKey,
    pricePerMillion: config.model.pricePerMillion,
  });
  // 强档按需配置：不配就和 fast 同一个模型（省心，也省钱）
  const strongModel =
    config.model.strong === undefined
      ? model
      : new OpenAIModel({
          baseUrl: config.model.strong.baseUrl ?? config.model.baseUrl,
          model: config.model.strong.model,
          apiKey: config.model.strong.apiKey ?? config.model.apiKey,
          ...(config.model.strong.pricePerMillion !== undefined
            ? { pricePerMillion: config.model.strong.pricePerMillion }
            : {}),
        });
  const models = new ModelRegistry({ fast: model, strong: strongModel }, model);
  const storage = new JsonStorage(config.storagePath);
  const events = new EventStore(config.eventsPath);
  const policy = new PolicyEngine(config.policy, { clock });
  const context = new DefaultContextBuilder({
    persona,
    memoryLimit: config.memoryLimit,
    budgetChars: config.budgetChars,
    ownerIds: config.ownerIds,
    ...(config.personaName !== undefined ? { personaName: config.personaName } : {}),
  });
  const paths = dataPaths(dirname(config.storagePath));
  const governor = new SendGovernor({ statePath: paths.sendState, healthPath: paths.sendHealth });
  const deferQueue = new DeferQueue(paths.defer);
  const intents = new IntentStore(paths.intents);
  const relations = new RelationStore(paths.relations);
  await relations.ensureFamiliarity(config.policy.allowedGroups ?? [], 0.5);
  const silenceOutcomes = new SilenceOutcomeTracker({
    clock,
    file: paths.silenceOutcomes,
    onOutcome: (record) => {
      void relations.noteSilenceOutcome(record.chatId, record.followedUp).catch(() => undefined);
    },
  });
  const webSearch = new BingSearch();
  const recentStore = new RecentStore({
    dir: join(dirname(config.storagePath), 'recent'),
    limit: config.context.recentLimit,
    ttlMs: config.context.recentTtlMinutes * 60_000,
  });
  return { config, clock, persona, model, models, storage, events, policy, context, recentStore, governor, deferQueue, intents, relations, silenceOutcomes, webSearch, paths };
}

/** 按 `TIDEPOOL_CONFIG` / 默认路径读配置再装配。 */
export async function bootstrapFromEnv(
  path: string = process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json',
): Promise<Runtime> {
  loadDotEnv();
  return bootstrap(await loadConfig(path));
}
