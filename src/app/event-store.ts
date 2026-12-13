import { appendFile, chmod, mkdir, rename, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

export type AgentEventType = 'turn' | 'ignore' | 'ops' | 'proactive' | 'defer';

export interface AgentEvent {
  v: 1;
  at: string;
  /** 一次用户消息一个 id：把要求、选型、调用、投递串起来 */
  requestId?: string;
  type: AgentEventType;
  chatId: string;
  capability?: string;
  tier?: string;
  reason?: string;
  costCny?: number;
  promptTokens?: number;
  completionTokens?: number;
  /** 统一判断对象：说/不说/推迟/离开 */
  action?: 'speak' | 'ignore' | 'defer' | 'leave';
  /** 判断来源：policy / humanize / schedule / safety / governor */
  source?: string;
  /** 0–1，判断把握 */
  confidence?: number;
  /** 推迟/沉默到什么时候失效 */
  expiresAt?: string;
  /** 需求档位变更记录（cheap / standard / best） */
  needLevel?: string;
  /** 实际调用的模型名（如 deepseek-flash / gpt-6.3-astra） */
  model?: string;
  /** 强档失败后降级到便宜档重试过 */
  fallback?: boolean;
  /** 命中前缀缓存的输入 token，用来对账 */
  cachedPromptTokens?: number;
  /** 决策时的时段与价格倍率，用来解释「为什么说 / 为什么不说」 */
  activity?: string;
  priceLabel?: string;
  multiplier?: number;
}

export type AgentEventInput = Omit<AgentEvent, 'v' | 'at'> & { at?: string };

/** 运行事件日志：JSONL 追加，供周报与预算判断使用。 */
export class EventStore {
  private readonly maxBytes: number;

  constructor(
    private readonly file: string,
    options: { maxBytes?: number } = {},
  ) {
    this.maxBytes = options.maxBytes ?? 5_000_000;
  }

  async append(event: AgentEventInput): Promise<void> {
    const record: AgentEvent = {
      v: 1,
      at: event.at ?? new Date().toISOString(),
      ...event,
    };
    await mkdir(dirname(this.file), { recursive: true });
    const info = await stat(this.file).catch(() => undefined);
    if (info !== undefined && info.size > this.maxBytes) {
      await rename(this.file, `${this.file}.1`).catch(() => undefined);
    }
    await appendFile(this.file, `${JSON.stringify(record)}\n`, 'utf8');
    await chmod(this.file, 0o600).catch(() => undefined);
  }
}
