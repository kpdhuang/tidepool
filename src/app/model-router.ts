import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Capability } from '../core/types.js';
import type { ClockPort } from '../ports/clock.js';
import type { ModelRoutingConfig, ModelTier } from '../policy/types.js';
import { DEFAULT_MODEL_ROUTING } from '../policy/types.js';
import { dayKey } from '../core/time.js';
import type { NeedLevel } from './need-level.js';

/** 需要推理/组织的任务信号：命中才值得在「认真」档上强模型。 */
const COMPLEX_DEMAND =
  /(分析|方案|设计|对比|为什么|怎么实现|代码|重构|评估|计划|步骤|原因|取舍|论证|详细|深入|解释|规划|帮我想|看看这个)/u;

/** 否定/追问信号：说明上一轮便宜档没答好，值得升级一次。 */
const ESCALATION_LANGUAGE =
  /(不对|错了|不是这个|不是这意思|再想|重新想|重新答|再答一次|没懂|没答到|没回答到|换个思路|认真(点|想)|还是不行|不准确)/u;

interface ModelRouterState {
  v: 1;
  day: string;
  strongCalls: number;
  strongCostCny: number;
  /** 每个私聊会话最后一次便宜档回复的时间（毫秒），用来判断追问 */
  lastFast: Record<string, number>;
}

export interface RoutingInput {
  text: string;
  chatId: string;
  chatType: 'private' | 'group';
  capability: Capability;
  /** 策略层原本给出的档位 */
  tier?: ModelTier;
  now: Date;
}

export type RoutingKind = 'plain' | 'upgraded' | 'quota-blocked';

export interface RoutingDecision {
  tier: ModelTier;
  /** 机器可读原因：need-quality / need-brief / need-best / escalation / strong-quota / ... */
  reason: string;
  kind: RoutingKind;
  /** 输出长度要求：brief = 这条只想要短答 */
  style?: 'brief' | 'normal';
}

export interface RecordTurnInput {
  chatId: string;
  chatType: 'private' | 'group';
  tier: ModelTier;
  at: Date;
  costCny: number;
}

export interface RouterSnapshot {
  day: string;
  strongCalls: number;
  strongLimit: number;
  strongCostCny: number;
  strongCostCapCny: number;
  qualityKeywords: readonly string[];
  speedKeywords: readonly string[];
}

const EMPTY_STATE: ModelRouterState = {
  v: 1,
  day: '',
  strongCalls: 0,
  strongCostCny: 0,
  lastFast: {},
};

export interface ModelRouterOptions {
  /** data/model-router.json */
  statePath: string;
  clock: ClockPort;
  config?: Partial<ModelRoutingConfig>;
  timeZone?: string;
  /** 当前需求档位（面板/命令设置，默认 standard） */
  level?: () => NeedLevel;
}

/**
 * 路由与配额。故意做得「失败向便宜档」：解析不了、没配额、状态文件坏了，都按 fast 走。
 * 状态落盘是为了重启后当天配额不清零。
 */
export class ModelRouter {
  private readonly statePath: string;
  private readonly clock: ClockPort;
  private readonly config: ModelRoutingConfig;
  private readonly timeZone: string;
  private readonly level: () => NeedLevel;
  private state: ModelRouterState = { ...EMPTY_STATE, lastFast: {} };
  /** 正在进行中的强档调用预占：防并发同时越过每日花费上限 */
  private reservedCny = 0;
  private saveTimer: NodeJS.Timeout | undefined;

  constructor(options: ModelRouterOptions) {
    this.statePath = options.statePath;
    this.clock = options.clock;
    this.config = { ...DEFAULT_MODEL_ROUTING, ...options.config };
    this.timeZone = options.timeZone ?? 'Asia/Shanghai';
    this.level = options.level ?? (() => 'standard');
  }

  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.statePath, 'utf8')) as Partial<ModelRouterState>;
      if (raw.v === 1 && typeof raw.day === 'string') {
        this.state = {
          v: 1,
          day: raw.day,
          strongCalls: Number.isFinite(raw.strongCalls) ? Number(raw.strongCalls) : 0,
          strongCostCny: Number.isFinite(raw.strongCostCny) ? Number(raw.strongCostCny) : 0,
          lastFast: typeof raw.lastFast === 'object' && raw.lastFast !== null ? { ...raw.lastFast } : {},
        };
      }
    } catch {
      this.state = { ...EMPTY_STATE, lastFast: {} };
    }
    this.rollover(this.clock.now());
  }

  snapshot(): RouterSnapshot {
    return {
      day: this.state.day,
      strongCalls: this.state.strongCalls,
      strongLimit: this.config.strongDailyLimit,
      strongCostCny: Math.round(this.state.strongCostCny * 1e6) / 1e6,
      strongCostCapCny: this.config.strongCostCapCny,
      qualityKeywords: this.config.qualityKeywords,
      speedKeywords: this.config.speedKeywords,
    };
  }

  /** 每次决策前调用：返回本轮该用哪档，以及为什么。 */
  route(input: RoutingInput): RoutingDecision {
    this.rollover(input.now);
    if (input.chatType === 'group') {
      return { tier: 'fast', reason: 'group-fast', kind: 'plain' };
    }
    const base = input.tier ?? 'fast';
    if (input.capability === 'L3') {
      return this.grant('owner-command', base === 'strong' ? 'plain' : 'upgraded');
    }
    // 陌生人/管理员私聊不给强档：能力不够，给便宜的。
    if (input.capability !== 'L2') {
      return { tier: 'fast', reason: 'routed-fast', kind: 'plain' };
    }
    // 用户只表达需求：这条消息要"认真"，还是"简单点"。
    // 档位是偏好，关键词是单条覆盖；模型由内部映射，不对用户暴露。
    if (this.matches(this.config.qualityKeywords, input.text)) {
      return this.grant('need-quality', 'upgraded');
    }
    if (this.matches(this.config.speedKeywords, input.text)) {
      return { tier: 'fast', reason: 'need-brief', kind: 'plain', style: 'brief' };
    }
    const level = this.level();
    if (level === 'cheap') return { tier: 'fast', reason: 'need-cheap', kind: 'plain' };
    if (this.isEscalation(input)) return this.grant('escalation', 'upgraded');
    // 「认真」是允许上强档，不是强制：寒暄/一句话天气这种低需求任务仍然便宜档。
    if (level === 'best') {
      return this.demand(input.text) === 'low'
        ? { tier: 'fast', reason: 'low-demand', kind: 'plain' }
        : this.grant('need-best', 'upgraded');
    }
    // 主人普通提问也走便宜档：问号不等于难题。
    return { tier: 'fast', reason: 'need-standard', kind: 'plain' };
  }

  /** 回复投递后调用：记录本轮档位与花费，供下轮配额和追问判断。 */
  recordTurn(input: RecordTurnInput): void {
    this.rollover(input.at);
    if (input.tier === 'strong') {
      this.state.strongCalls += 1;
      this.state.strongCostCny += Math.max(0, input.costCny);
    } else if (input.chatType === 'private') {
      this.state.lastFast[input.chatId] = input.at.getTime();
    }
    this.prune(input.at);
    this.scheduleSave();
  }

  /**
   * 强档调用前预占一笔最坏花费，返回释放函数（调用结束后必须执行）。
   * 每天上限是硬约束，不能等回复完才记账。
   */
  reserveStrong(): (() => void) | undefined {
    if (this.config.strongCostCapCny <= 0) return undefined;
    const estimate = 0.05;
    this.reservedCny += estimate;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.reservedCny = Math.max(0, this.reservedCny - estimate);
    };
  }

  /** 测试/关停前把状态写完。 */
  async flush(): Promise<void> {
    if (this.saveTimer !== undefined) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    await this.save();
  }

  private grant(reason: string, kind: RoutingKind): RoutingDecision {
    if (!this.hasQuota()) return { tier: 'fast', reason: 'strong-quota', kind: 'quota-blocked' };
    return { tier: 'strong', reason, kind };
  }

  private hasQuota(): boolean {
    if (this.config.strongDailyLimit <= 0) return false;
    if (this.state.strongCalls >= this.config.strongDailyLimit) return false;
    if (
      this.config.strongCostCapCny > 0 &&
      this.state.strongCostCny + this.reservedCny >= this.config.strongCostCapCny
    ) {
      return false;
    }
    return true;
  }

  /** 任务需求粗分：low = 寒暄/单一事实，mid/high = 需要组织或推理。 */
  private demand(text: string): 'low' | 'mid' | 'high' {
    const trimmed = text.trim();
    if (trimmed.length === 0) return 'low';
    if (COMPLEX_DEMAND.test(trimmed)) return 'high';
    if (trimmed.length <= 8) return 'low';
    if (trimmed.length >= 24 || /[?？]/u.test(trimmed)) return 'mid';
    return 'mid';
  }

  private matches(keywords: readonly string[], text: string): boolean {
    const normalized = text.trim().toLowerCase();
    if (normalized.length === 0) return false;
    return keywords.some((word) => normalized.includes(word.toLowerCase()));
  }

  private isEscalation(input: RoutingInput): boolean {
    const last = this.state.lastFast[input.chatId];
    if (last === undefined) return false;
    if (input.now.getTime() - last > this.config.escalationWindowMs) return false;
    return ESCALATION_LANGUAGE.test(input.text);
  }

  private rollover(now: Date): void {
    const key = dayKey(now, this.timeZone);
    if (this.state.day === key) return;
    this.state = { v: 1, day: key, strongCalls: 0, strongCostCny: 0, lastFast: {} };
    this.scheduleSave();
  }

  private prune(now: Date): void {
    const cutoff = now.getTime() - Math.max(this.config.escalationWindowMs, 60_000) * 4;
    for (const [chatId, at] of Object.entries(this.state.lastFast)) {
      if (at < cutoff) delete this.state.lastFast[chatId];
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer !== undefined) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      void this.save().catch(() => undefined);
    }, 200);
    this.saveTimer.unref?.();
  }

  private async save(): Promise<void> {
    const file = this.statePath;
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    await rename(tmp, file);
  }
}
