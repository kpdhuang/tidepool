import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { DEFAULT_MODEL_ROUTING, DEFAULT_POLICY_CONFIG } from './policy/types.js';
import type { ModelRoutingConfig, PolicyEngineConfig } from './policy/types.js';
import { DEFAULT_GOVERNOR } from './app/send-governor.js';
import type { GovernorConfig } from './app/send-governor.js';
import { DEFAULT_STICKER_CONFIG, type StickerConfig } from './stickers/pipeline.js';
import { DEFAULT_INITIATIVE, type InitiativeConfig } from './app/initiative.js';
import { DEFAULT_SCHEDULE, type ScheduleConfig } from './app/schedule.js';
import { DEFAULT_PRESENCE, type PresenceConfig } from './app/presence.js';

/** 运行时配置：所有外部输入都在这里，JSON 可写，环境变量可覆盖。 */
export interface TidepoolConfig {
  ownerIds: string[];
  /** 能用 ! 指令、但不是主人（不参与人格/记忆/语音） */
  adminIds: string[];
  transport: {
    /** NapCat OneBot v11 WebSocket */
    url: string;
    /** 和 NapCat 配置里一致 */
    accessToken?: string;
  };
  model: {
    baseUrl: string;
    model: string;
    apiKey: string;
    pricePerMillion?: { input: number; output: number; cacheHitInput?: number };
    /** 采样参数（中转站模型要求不同时覆盖） */
    params?: {
      temperature?: number;
      frequencyPenalty?: number;
      presencePenalty?: number;
      reasoningEffort?: 'low' | 'medium' | 'high' | 'xhigh';
      thinking?: 'enabled' | 'disabled';
    };
    /** 备用模型：面板上一键切换（primary / alt） */
    alt?: {
      name?: string;
      baseUrl: string;
      model: string;
      apiKey?: string;
      pricePerMillion?: { input: number; output: number; cacheHitInput?: number };
      params?: {
        temperature?: number;
        frequencyPenalty?: number;
        presencePenalty?: number;
        reasoningEffort?: 'low' | 'medium' | 'high' | 'xhigh';
        thinking?: 'enabled' | 'disabled';
      };
    };
    /** 强档模型（需要动脑的私聊）；不配就和 model 同一个 */
    strong?: {
      baseUrl?: string;
      model: string;
      apiKey?: string;
      pricePerMillion?: { input: number; output: number; cacheHitInput?: number };
      params?: {
      temperature?: number;
      frequencyPenalty?: number;
      presencePenalty?: number;
      reasoningEffort?: 'low' | 'medium' | 'high' | 'xhigh';
      thinking?: 'enabled' | 'disabled';
    };
    };
  };
  storagePath: string;
  eventsPath: string;
  /** 各类运行数据文件；默认都在 data/ 下 */
  paths: {
    inbox: string;
    audit: string;
    proposals: string;
    interests: string;
    reminders: string;
    reports: string;
    groupMemory: string;
    glossary: string;
  };
  personaDir?: string;
  /** 她叫什么；留空用 persona.json 里的 name。部署时由用户填，设置页可改 */
  personaName?: string;
  memoryLimit: number;
  budgetChars: number;
  context: { recentLimit: number; recentTtlMinutes: number };
  proactive?: { probability: number; minWeight: number };
  /** 主动搭话的闸门：每天几次、间隔、静默阈值、预算占比 */
  initiative: InitiativeConfig;
  /** 时段表：上班/午休/下班/晚间，决定语气、长度、是否攒问题 */
  schedule: ScheduleConfig;
  /** 在线状态跟随作息（默认开） */
  presence: PresenceConfig;
  /** 额外通道（可选）；OneBot 永远在，其余平台默认关 */
  channels: {
    telegram?: { enabled: boolean; token: string; allowedChats?: string[] };
  };
  vision: {
    provider: 'ocr' | 'ollama' | 'openai' | 'blip' | 'florence' | 'off';
    model: string;
    baseUrl: string;
    apiKey?: string;
  };
  asr: {
    pythonPath: string;
    scriptPath: string;
    silkScriptPath: string;
    ffmpegPath: string;
  };
  bilibridge: { scriptPath: string; nodePath?: string };
  net: { interface: string; probeUrl: string };
  stickers: StickerConfig;
  speaker: {
    enabled: boolean;
    device: string;
    volume: number;
    pitch: number;
    piper: string;
    model: string;
    maxChars: number;
    engine: 'piper' | 'kokoro' | 'sherpa';
    kokoroVoice: string;
    preset: 'normal' | 'moss';
    kokoroPython: string;
    kokoroScript: string;
    sherpaPython: string;
    sherpaScript: string;
    sherpaSpeaker: number;
    sherpaUrl: string;
  };
  policy: PolicyEngineConfig;
  /** 模型路由：默认便宜档，明确信号才升级（不配则用默认值） */
  routing?: ModelRoutingConfig;
  /** 发送治理（限速/间隔/上限）；不配就用 DEFAULT_GOVERNOR */
  governor: GovernorConfig;
}

type RawSections = 'policy' | 'model' | 'transport' | 'vision' | 'paths' | 'asr' | 'bilibridge' | 'net' | 'speaker' | 'context' | 'initiative' | 'schedule' | 'presence' | 'channels' | 'governor';

export type RawConfig = Omit<Partial<TidepoolConfig>, RawSections> & {
  policy?: Partial<PolicyEngineConfig>;
  model?: Partial<TidepoolConfig['model']>;
  transport?: Partial<TidepoolConfig['transport']>;
  vision?: Partial<TidepoolConfig['vision']>;
  paths?: Partial<TidepoolConfig['paths']>;
  asr?: Partial<TidepoolConfig['asr']>;
  bilibridge?: Partial<TidepoolConfig['bilibridge']>;
  net?: Partial<TidepoolConfig['net']>;
  speaker?: Partial<TidepoolConfig['speaker']>;
  context?: Partial<TidepoolConfig['context']>;
  initiative?: Partial<InitiativeConfig>;
  schedule?: Partial<Omit<ScheduleConfig, 'defer'>> & { defer?: Partial<ScheduleConfig['defer']> };
  presence?: Partial<PresenceConfig>;
  channels?: TidepoolConfig['channels'];
  governor?: Partial<GovernorConfig>;
};

export interface ConfigIssue {
  level: 'error' | 'warn';
  field: string;
  message: string;
}

/** 家目录下的默认路径（可移植：白纸包解到别人家目录也能用）。 */
function joinHome(rel: string): string {
  return `${homedir().replace(/\/+$/, '')}/${rel}`;
}

/** 默认值 + 环境变量覆盖 + JSON；优先级：环境变量 > JSON > 默认。 */
export function buildConfig(raw: RawConfig, environment: NodeJS.ProcessEnv = process.env): TidepoolConfig {
  const read = (name: string): string | undefined => {
    const value = environment[name];
    return value !== undefined && value.trim().length > 0 ? value.trim() : undefined;
  };
  const readList = (name: string): string[] | undefined => {
    const value = read(name);
    return value === undefined ? undefined : value.split(',').map((i) => i.trim()).filter((i) => i.length > 0);
  };
  const readNumber = (name: string): number | undefined => {
    const value = read(name);
    if (value === undefined) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const dataDir = read('TIDEPOOL_DATA_DIR');
  const dataPath = (name: string): string => (dataDir === undefined ? `data/${name}` : `${dataDir}/${name}`);

  const ownerIds = readList('TIDEPOOL_OWNER_IDS') ?? raw.ownerIds ?? [];
  const adminIds = readList('TIDEPOOL_ADMIN_IDS') ?? raw.adminIds ?? [];
  const apiKey =
    (raw.model?.apiKey ?? '').trim() || read('TIDEPOOL_MODEL_KEY') || read('DEEPSEEK_API_KEY') || '';
  const modelBase = read('TIDEPOOL_MODEL_BASE_URL') ?? raw.model?.baseUrl ?? 'https://api.deepseek.com';
  const modelName = read('TIDEPOOL_MODEL') ?? raw.model?.model ?? 'deepseek-chat';

  const policyOverrides: Partial<PolicyEngineConfig> = {
    ...raw.policy,
    ...(read('TIDEPOOL_BOT_ID') !== undefined ? { botId: read('TIDEPOOL_BOT_ID') } : {}),
    ...(readList('TIDEPOOL_ALLOWED_GROUPS') !== undefined
      ? { allowedGroups: readList('TIDEPOOL_ALLOWED_GROUPS') }
      : {}),
    ...(readList('TIDEPOOL_ALIASES') !== undefined ? { aliases: readList('TIDEPOOL_ALIASES') } : {}),
    ...(readNumber('TIDEPOOL_DAILY_BUDGET') !== undefined
      ? { dailyCostCny: readNumber('TIDEPOOL_DAILY_BUDGET') }
      : {}),
  };

  const speakerDefaults: TidepoolConfig['speaker'] = {
    enabled: true,
    device: 'plughw:1,0',
    volume: 70,
    pitch: 0,
    piper: joinHome('.dsh/tts-venv/bin/piper'),
    model: joinHome('.dsh/tts/zh_CN-huayan-medium.onnx'),
    maxChars: 160,
    engine: 'sherpa',
    kokoroVoice: 'zf_001',
    preset: 'moss',
    kokoroPython: joinHome('.dsh/kokoro-venv/bin/python'),
    kokoroScript: 'scripts/kokoro-tts.py',
    sherpaPython: joinHome('.dsh/sherpa-venv/bin/python'),
    sherpaScript: 'scripts/sherpa-tts.py',
    sherpaSpeaker: 100,
    sherpaUrl: 'http://127.0.0.1:11436',
  };

  const routing = parseRouting(raw.routing);
  return {
    ownerIds,
    ...(routing !== undefined ? { routing } : {}),
    adminIds,
    transport: {
      url: read('TIDEPOOL_QQ_WS') ?? raw.transport?.url ?? 'ws://127.0.0.1:3001',
      ...(read('TIDEPOOL_QQ_TOKEN') ?? raw.transport?.accessToken) !== undefined
        ? { accessToken: read('TIDEPOOL_QQ_TOKEN') ?? raw.transport?.accessToken }
        : {},
    },
    model: {
      baseUrl: modelBase,
      model: modelName,
      apiKey,
      pricePerMillion: raw.model?.pricePerMillion,
      ...(raw.model?.params !== undefined ? { params: raw.model.params } : {}),
      ...(raw.model?.alt !== undefined
        ? {
            alt: {
              ...raw.model.alt,
              apiKey: (raw.model.alt.apiKey ?? '').trim() || read('DEEPSEEK_API_KEY') || '',
            },
          }
        : {}),
      ...(raw.model?.strong !== undefined ? { strong: raw.model.strong } : {}),
    },
    storagePath: read('TIDEPOOL_MEMORY_PATH') ?? raw.storagePath ?? dataPath('memory.json'),
    eventsPath: read('TIDEPOOL_EVENTS_PATH') ?? raw.eventsPath ?? dataPath('events.jsonl'),
    paths: {
      inbox: raw.paths?.inbox ?? dataPath('dev-inbox.jsonl'),
      audit: raw.paths?.audit ?? dataPath('audit.jsonl'),
      proposals: raw.paths?.proposals ?? dataPath('proposals.jsonl'),
      interests: raw.paths?.interests ?? dataPath('interests.json'),
      reminders: raw.paths?.reminders ?? dataPath('reminders.json'),
      reports: raw.paths?.reports ?? dataPath('reports'),
      groupMemory: raw.paths?.groupMemory ?? dataPath('memory/groups'),
      glossary: raw.paths?.glossary ?? dataPath('glossary.json'),
    },
    personaDir: raw.personaDir,
    ...(read('TIDEPOOL_PERSONA_NAME') ?? raw.personaName !== undefined
      ? { personaName: read('TIDEPOOL_PERSONA_NAME') ?? raw.personaName }
      : {}),
    memoryLimit: raw.memoryLimit ?? 5,
    budgetChars: raw.budgetChars ?? 3000,
    context: {
      recentLimit: raw.context?.recentLimit ?? 32,
      recentTtlMinutes: raw.context?.recentTtlMinutes ?? 45,
    },
    proactive: raw.proactive ?? { probability: 0.3, minWeight: 0.5 },
    schedule: {
      ...DEFAULT_SCHEDULE,
      ...raw.schedule,
      defer: { ...DEFAULT_SCHEDULE.defer, ...raw.schedule?.defer },
      periods: raw.schedule?.periods ?? DEFAULT_SCHEDULE.periods,
    },
    presence: { ...DEFAULT_PRESENCE, ...raw.presence },
    channels: raw.channels ?? {},
    initiative: {
      ...DEFAULT_INITIATIVE,
      ...raw.initiative,
      ...(read('TIDEPOOL_INITIATIVE_ENABLED') !== undefined
        ? { enabled: !['0', 'off', 'false', 'no'].includes(read('TIDEPOOL_INITIATIVE_ENABLED')!.toLowerCase()) }
        : {}),
      ...(readNumber('TIDEPOOL_INITIATIVE_ACTIVE_MINUTES') !== undefined
        ? { activeSuppressMinutes: readNumber('TIDEPOOL_INITIATIVE_ACTIVE_MINUTES') }
        : {}),
    },
    vision: {
      provider: (read('TIDEPOOL_VISION_PROVIDER') as TidepoolConfig['vision']['provider'] | undefined) ?? raw.vision?.provider ?? 'ocr',
      model: raw.vision?.model ?? 'moondream',
      baseUrl: read('TIDEPOOL_VISION_URL') ?? raw.vision?.baseUrl ?? 'http://127.0.0.1:11434',
      ...(raw.vision?.apiKey !== undefined
        ? { apiKey: raw.vision.apiKey }
        : read('VISION_API_KEY') !== undefined
          ? { apiKey: read('VISION_API_KEY') }
          : {}),
    },
    asr: {
      pythonPath: read('TIDEPOOL_ASR_PYTHON') ?? raw.asr?.pythonPath ?? joinHome('.dsh/bilibili/asr-venv/bin/python'),
      scriptPath: read('TIDEPOOL_ASR_SCRIPT') ?? raw.asr?.scriptPath ?? 'scripts/asr-file.py',
      silkScriptPath: raw.asr?.silkScriptPath ?? 'scripts/silk-to-wav.py',
      ffmpegPath: read('TIDEPOOL_FFMPEG') ?? raw.asr?.ffmpegPath ?? 'ffmpeg',
    },
    bilibridge: {
      scriptPath: read('TIDEPOOL_BRIDGE_SCRIPT') ?? raw.bilibridge?.scriptPath ?? 'scripts/bilibridge-search.mjs',
      ...(raw.bilibridge?.nodePath !== undefined ? { nodePath: raw.bilibridge.nodePath } : {}),
    },
    net: {
      interface: read('TIDEPOOL_NET_IFACE') ?? raw.net?.interface ?? 'wlp1s0',
      probeUrl: read('TIDEPOOL_NET_PROBE') ?? raw.net?.probeUrl ?? 'http://connect.rom.miui.com/generate_204',
    },
    stickers: raw.stickers ?? DEFAULT_STICKER_CONFIG,
    speaker: {
      ...speakerDefaults,
      ...raw.speaker,
      ...(read('TIDEPOOL_SHERPA_URL') !== undefined ? { sherpaUrl: read('TIDEPOOL_SHERPA_URL') } : {}),
      ...(read('TIDEPOOL_AUDIO_DEVICE') !== undefined ? { device: read('TIDEPOOL_AUDIO_DEVICE') } : {}),
    },
    policy: { ...DEFAULT_POLICY_CONFIG, ...policyOverrides },
    governor: { ...DEFAULT_GOVERNOR, ...raw.governor },
  };
}

const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

function isLocalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return LOCAL_HOSTS.includes(parsed.hostname);
  } catch {
    return false;
  }
}

/** 配置校验：error 拒绝启动，warn 只提示。 */
export function validateConfig(config: TidepoolConfig): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const error = (field: string, message: string): void => {
    issues.push({ level: 'error', field, message });
  };
  const warn = (field: string, message: string): void => {
    issues.push({ level: 'warn', field, message });
  };

  if (config.ownerIds.length === 0) error('ownerIds', '至少要有一个主人 QQ');
  if (config.ownerIds.some((id) => !/^\d+$/.test(id))) error('ownerIds', '主人 QQ 必须是纯数字');
  if (config.adminIds.some((id) => !/^\d+$/.test(id))) error('adminIds', '管理员 QQ 必须是纯数字');
  if (config.adminIds.some((id) => config.ownerIds.includes(id))) {
    warn('adminIds', '管理员里包含主人，会被当作主人处理');
  }
  if (config.model.apiKey.length === 0) error('model.apiKey', '缺少模型 key（配置或 DEEPSEEK_API_KEY）');
  if (!/^https?:\/\//.test(config.model.baseUrl)) error('model.baseUrl', '模型地址必须是 http(s)');
  if (!/^wss?:\/\//.test(config.transport.url)) error('transport.url', 'NapCat 地址必须是 ws(s)');
  if (!isLocalUrl(config.transport.url) && (config.transport.accessToken ?? '').length === 0) {
    error('transport.accessToken', 'NapCat 不在本机却没配 token');
  }
  if (config.policy.allowedGroups === undefined || config.policy.allowedGroups.length === 0) {
    warn('policy.allowedGroups', '没有配置允许的群 → 所有群都会回复（含陌生人）');
  }
  if (config.policy.botId.length === 0) warn('policy.botId', '没配机器人 QQ，@ 检测会失效');
  if (config.policy.aliases.length === 0) warn('policy.aliases', '没配称呼，群里叫名字检测会失效');
  if (config.vision.provider !== 'off' && !isLocalUrl(config.vision.baseUrl)) {
    warn('vision.baseUrl', '识图服务不在本机，图片会上传出去');
  }
  if (config.speaker.enabled && !localDevice(config.speaker.device)) {
    warn('speaker.device', `音频设备 ${config.speaker.device} 不是本机 ALSA 设备名`);
  }
  if (config.policy.dailyCostCny <= 0) warn('policy.dailyCostCny', '每日预算为 0，会一直沉默');
  return issues;
}

function localDevice(device: string): boolean {
  return device.startsWith('plughw:') || device.startsWith('hw:') || device === 'default' || device === 'pulse';
}

/** 打印/展示时把 key、token 打码。 */
export function redactConfig(config: TidepoolConfig): Record<string, unknown> {
  const mask = (value: string | undefined): string | undefined =>
    value === undefined || value.length === 0 ? value : `${value.slice(0, 4)}…${value.slice(-4)}`;
  return {
    ownerIds: config.ownerIds,
    adminIds: config.adminIds,
    transport: { url: config.transport.url, accessToken: mask(config.transport.accessToken) },
    model: { baseUrl: config.model.baseUrl, model: config.model.model, apiKey: mask(config.model.apiKey) },
    vision: { ...config.vision, apiKey: mask(config.vision.apiKey) },
    policy: {
      botId: config.policy.botId,
      aliases: config.policy.aliases,
      allowedGroups: config.policy.allowedGroups,
      dailyCostCny: config.policy.dailyCostCny,
    },
    storagePath: config.storagePath,
    eventsPath: config.eventsPath,
    paths: config.paths,
    context: config.context,
    asr: config.asr,
    bilibridge: config.bilibridge,
    net: config.net,
    speaker: config.speaker,
  };
}

/** 读取并校验配置；有 error 直接抛，warn 打到 stderr。 */
export async function loadConfig(path: string): Promise<TidepoolConfig> {
  let raw: RawConfig;
  try {
    raw = JSON.parse(await readFile(path, 'utf8')) as RawConfig;
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`读不到配置 ${path}: ${reason}`);
  }

  const config = buildConfig(raw);

  // 自优化闭环的覆盖层：config/tuning.json（由 tune 定时任务写，带上下界校验）
  try {
    const overlay = JSON.parse(
      await readFile(path.replace(/[^/]+$/, 'tuning.json'), 'utf8'),
    ) as { policy?: Partial<{ followUpProbability: number; maxEngagedTurns: number; followUpMs: number }> };
    const patch = overlay.policy;
    if (patch !== undefined) {
      if (typeof patch.followUpProbability === 'number') {
        config.policy.followUpProbability = Math.min(0.95, Math.max(0.5, patch.followUpProbability));
      }
      if (typeof patch.maxEngagedTurns === 'number') {
        config.policy.maxEngagedTurns = Math.min(14, Math.max(2, Math.round(patch.maxEngagedTurns)));
      }
      if (typeof patch.followUpMs === 'number') {
        config.policy.followUpMs = Math.min(600_000, Math.max(120_000, Math.round(patch.followUpMs)));
      }
    }
  } catch {
    // 没有覆盖层就用默认值
  }

  const issues = validateConfig(config);
  const errors = issues.filter((issue) => issue.level === 'error');
  for (const issue of issues.filter((item) => item.level === 'warn')) {
    console.error(`[config] 警告 ${issue.field}: ${issue.message}`);
  }
  if (errors.length > 0) {
    throw new Error(`配置有问题：\n${errors.map((issue) => `- ${issue.field}: ${issue.message}`).join('\n')}`);
  }
  return config;
}

/** 路由配置：宽松解析，缺字段用默认值；数值非法就当没配。 */
function parseRouting(raw: unknown): ModelRoutingConfig | undefined {
  if (raw === undefined || raw === null || typeof raw !== 'object') return undefined;
  const doc = raw as Record<string, unknown>;
  const limit = Number(doc.strongDailyLimit);
  const cap = Number(doc.strongCostCapCny);
  const windowMs = Number(doc.escalationWindowMs);
  const readWords = (value: unknown, fallback: readonly string[]): readonly string[] =>
    Array.isArray(value)
      ? value.filter((word): word is string => typeof word === 'string' && word.trim().length > 0)
      : fallback;
  return {
    strongDailyLimit: Number.isFinite(limit) && limit >= 0 ? Math.floor(limit) : DEFAULT_MODEL_ROUTING.strongDailyLimit,
    strongCostCapCny: Number.isFinite(cap) && cap >= 0 ? cap : DEFAULT_MODEL_ROUTING.strongCostCapCny,
    escalationWindowMs:
      Number.isFinite(windowMs) && windowMs >= 0 ? Math.floor(windowMs) : DEFAULT_MODEL_ROUTING.escalationWindowMs,
    qualityKeywords: readWords(doc.qualityKeywords, DEFAULT_MODEL_ROUTING.qualityKeywords),
    speedKeywords: readWords(doc.speedKeywords, DEFAULT_MODEL_ROUTING.speedKeywords),
    strongPeakDiscount:
      typeof doc.strongPeakDiscount === 'boolean' ? doc.strongPeakDiscount : DEFAULT_MODEL_ROUTING.strongPeakDiscount,
  };
}
