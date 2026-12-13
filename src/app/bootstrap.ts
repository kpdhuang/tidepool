import { dirname, join } from 'node:path';
import { loadConfig, type TidepoolConfig } from '../config.js';
import { OpenAIModel } from '../adapters/model-openai.js';
import { SwitchableModel } from './model-switchable.js';
import type { ModelPort } from '../ports/model.js';
import { JsonStorage } from '../adapters/storage-json.js';
import type { ClockPort } from '../ports/clock.js';
import { PolicyEngine } from '../policy/engine.js';
import { ModelRouter } from './model-router.js';
import { NeedLevelStore } from './need-level.js';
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
import { WebImageSearch } from '../adapters/image-search.js';
import { dataPaths, type DataPaths } from './paths.js';
import { loadDotEnv } from './dotenv.js';

/** 装配结果：主进程和各 CLI 用同一套依赖，换实现只改 bootstrap。 */
export interface Runtime {
  config: TidepoolConfig;
  clock: ClockPort;
  persona: Persona;
  model: ModelPort;
  models: ModelRegistry;
  storage: JsonStorage;
  events: EventStore;
  policy: PolicyEngine;
  /** 模型升级路由（只在配了 strong + routing 时存在） */
  router?: ModelRouter;
  /** 需求档位（省钱/标准/认真），面板与聊天命令共用 */
  needLevel: NeedLevelStore;
  context: DefaultContextBuilder;
  recentStore: RecentStore;
  /** 下面这些运行态也由装配点建，CLI/主进程都用同一份 */
  governor: SendGovernor;
  deferQueue: DeferQueue;
  intents: IntentStore;
  relations: RelationStore;
  silenceOutcomes: SilenceOutcomeTracker;
  webSearch: BingSearch;
  imageSearch: WebImageSearch;
  paths: DataPaths;
}

/**
 * 唯一装配点：模型 / 存储 / 事件 / 策略 / 上下文 / 人格 / 短期记录都在这里建。
 * CLI 不要再自己 new 这些类——否则换供应商时得挨个文件改。
 */
export async function bootstrap(config: TidepoolConfig): Promise<Runtime> {
  const clock: ClockPort = { now: () => new Date() };
  const paths = dataPaths(dirname(config.storagePath));
  const persona = config.personaDir ? await loadPersonaFromDir(config.personaDir) : GENERIC_PERSONA;
  const primaryModel = new OpenAIModel({
    baseUrl: config.model.baseUrl,
    model: config.model.model,
    label: config.model.model,
    apiKey: config.model.apiKey,
    pricePerMillion: config.model.pricePerMillion,
    ...(config.model.params !== undefined ? { params: config.model.params } : {}),
  });
  // 备用模型：面板一键切换（primary / alt），切换后下一条消息生效
  const altModel =
    config.model.alt === undefined
      ? undefined
      : new OpenAIModel({
          baseUrl: config.model.alt.baseUrl,
          model: config.model.alt.model,
          label: config.model.alt.model,
          apiKey: config.model.alt.apiKey ?? '',
          ...(config.model.alt.pricePerMillion !== undefined
            ? { pricePerMillion: config.model.alt.pricePerMillion }
            : {}),
          ...(config.model.alt.params !== undefined ? { params: config.model.alt.params } : {}),
        });
  const model =
    altModel === undefined
      ? primaryModel
      : new SwitchableModel({ primary: primaryModel, alt: altModel, statePath: paths.modelProvider });
  // 强档按需配置：不配就和 fast 同一个模型（省心，也省钱）
  const strongBase =
    config.model.strong === undefined
      ? primaryModel
      : new OpenAIModel({
          baseUrl: config.model.strong.baseUrl ?? config.model.baseUrl,
          model: config.model.strong.model,
          label: config.model.strong.model,
          apiKey: config.model.strong.apiKey ?? config.model.apiKey,
          ...(config.model.strong.pricePerMillion !== undefined
            ? { pricePerMillion: config.model.strong.pricePerMillion }
            : {}),
          ...(config.model.strong.params !== undefined ? { params: config.model.strong.params } : {}),
        });
  const strongModel =
    altModel === undefined || strongBase === primaryModel
      ? model
      : new SwitchableModel({ primary: strongBase, alt: altModel, statePath: paths.modelProvider });
  const models = new ModelRegistry({ fast: model, strong: strongModel }, model);
  const storage = new JsonStorage(config.storagePath);
  const events = new EventStore(config.eventsPath);
  // 强档 + 路由配置都在才启用配额；否则保持原来的「策略层直接定档」行为。
  const needLevel = new NeedLevelStore(paths.needLevel);
  await needLevel.load();
  needLevel.startPolling();
  const router =
    config.model.strong !== undefined && config.routing !== undefined
      ? new ModelRouter({
          statePath: paths.modelRouter,
          clock,
          config: config.routing,
          timeZone: config.policy.timezone,
          level: () => needLevel.current(),
        })
      : undefined;
  if (router !== undefined) await router.load();
  const policy = new PolicyEngine(config.policy, { clock, ...(router !== undefined ? { router } : {}) });
  const context = new DefaultContextBuilder({
    persona,
    memoryLimit: config.memoryLimit,
    budgetChars: config.budgetChars,
    ownerIds: config.ownerIds,
    ...(config.personaName !== undefined ? { personaName: config.personaName } : {}),
  });
  const governor = new SendGovernor({
    statePath: paths.sendState,
    healthPath: paths.sendHealth,
    config: config.governor,
  });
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
  const imageSearch = new WebImageSearch();
  const recentStore = new RecentStore({
    dir: join(dirname(config.storagePath), 'recent'),
    limit: config.context.recentLimit,
    ttlMs: config.context.recentTtlMinutes * 60_000,
  });
  return {
    config,
    clock,
    persona,
    model,
    models,
    storage,
    events,
    policy,
    ...(router !== undefined ? { router } : {}),
    needLevel,
    context,
    recentStore,
    governor,
    deferQueue,
    intents,
    relations,
    silenceOutcomes,
    webSearch,
    imageSearch,
    paths,
  };
}

/** 按 `TIDEPOOL_CONFIG` / 默认路径读配置再装配。 */
export async function bootstrapFromEnv(
  path: string = process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json',
): Promise<Runtime> {
  loadDotEnv();
  return bootstrap(await loadConfig(path));
}
