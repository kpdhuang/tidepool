/**
 * Telegram 通道（可选）。
 *
 * 不依赖任何 SDK：Bot API 就是 HTTP + JSON，用 fetch 做长轮询。
 * 只有配置里 enabled 且有 token 时才会被创建，默认不连。
 *
 * 已知边界：
 *   - 图片/语音暂时不收（需要 getFile 二次下载），只处理文字和 caption
 *   - 群里的 @ 只有 @<bot用户名> 或「回复机器人」才算提到她
 */
import type { Channel, ChatType, Message, OutgoingMessage } from '../core/types.js';
import type { MessageHandler, TransportPort } from '../ports/transport.js';

export interface TelegramOptions {
  token: string;
  /** 非空时只处理这些 chat id（私聊是用户 id，群是负数） */
  allowedChats?: readonly string[];
  apiBase?: string;
  pollTimeoutSeconds?: number;
  /** 测试注入；生产用全局 fetch */
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}

interface TelegramEntity {
  type: string;
  offset: number;
  length: number;
  user?: { id: number };
}

interface TelegramMessage {
  message_id: number;
  date: number;
  text?: string;
  caption?: string;
  from?: { id: number; first_name?: string; last_name?: string; username?: string };
  chat: { id: number; type: string };
  entities?: TelegramEntity[];
  caption_entities?: TelegramEntity[];
  reply_to_message?: { from?: { id: number } };
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
}

interface TelegramResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class TelegramTransport implements TransportPort {
  readonly name = 'telegram';
  readonly channel = 'telegram' as const satisfies Channel;

  private readonly handlers: MessageHandler[] = [];
  private running = false;
  private offset = 0;
  private selfId = '';
  private selfUsername = '';
  private readonly allowed: Set<string>;
  private readonly apiBase: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: TelegramOptions) {
    this.allowed = new Set(options.allowedChats ?? []);
    this.apiBase = options.apiBase ?? 'https://api.telegram.org';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async start(): Promise<void> {
    if (this.options.token.length === 0) throw new Error('Telegram token 为空');
    const me = await this.call<{ id: number; username?: string }>('getMe');
    this.selfId = String(me.id);
    this.selfUsername = me.username ?? '';
    this.running = true;
    this.options.log?.(`telegram: 已登录 @${this.selfUsername || '?'}`);
    void this.poll();
  }

  async stop(): Promise<void> {
    this.running = false;
  }

  async send(message: OutgoingMessage): Promise<void> {
    if (message.text.trim().length === 0) return;
    await this.call('sendMessage', {
      chat_id: message.chatId,
      text: message.text,
      disable_web_page_preview: true,
    });
  }

  onMessage(handler: MessageHandler): () => void {
    this.handlers.push(handler);
    return () => {
      const index = this.handlers.indexOf(handler);
      if (index >= 0) this.handlers.splice(index, 1);
    };
  }

  /** 把一条 Telegram message 映射成内部 Message；不认识的返回 undefined。 */
  toMessage(raw: TelegramMessage): Message | undefined {
    const text = (raw.text ?? raw.caption ?? '').trim();
    if (text.length === 0) return undefined;

    const chatId = String(raw.chat.id);
    if (this.allowed.size > 0 && !this.allowed.has(chatId)) return undefined;

    const chatType: ChatType = raw.chat.type === 'private' ? 'private' : 'group';
    const mentions: string[] = [];
    for (const entity of [...(raw.entities ?? []), ...(raw.caption_entities ?? [])]) {
      if (entity.type === 'text_mention' && entity.user !== undefined) {
        mentions.push(String(entity.user.id));
      }
      if (entity.type === 'mention' && this.selfUsername.length > 0) {
        const name = text.slice(entity.offset, entity.offset + entity.length);
        if (name.toLowerCase() === `@${this.selfUsername.toLowerCase()}`) mentions.push(this.selfId);
      }
    }
    // 回复她自己的消息，在群里算「被点名」
    if (raw.reply_to_message?.from?.id !== undefined && String(raw.reply_to_message.from.id) === this.selfId) {
      mentions.push(this.selfId);
    }

    const from = raw.from;
    const name = [from?.first_name, from?.last_name].filter((part) => part !== undefined && part.length > 0).join(' ');

    return {
      v: 1,
      id: `tg-${raw.message_id}`,
      channel: 'telegram',
      chatType,
      chatId,
      senderId: from === undefined ? chatId : String(from.id),
      ...(name.length > 0 ? { senderName: name } : {}),
      text,
      mentions: [...new Set(mentions)],
      at: new Date(raw.date * 1_000).toISOString(),
    };
  }

  private async poll(): Promise<void> {
    while (this.running) {
      try {
        const updates = await this.call<TelegramUpdate[]>('getUpdates', {
          offset: this.offset,
          timeout: this.options.pollTimeoutSeconds ?? 20,
          allowed_updates: ['message'],
        });
        // 每轮都让出一次宏任务：全是微任务会把定时器（包括 stop）饿死
        await sleep(updates.length === 0 ? 100 : 0);
        for (const update of updates) {
          this.offset = update.update_id + 1;
          if (update.message === undefined) continue;
          const message = this.toMessage(update.message);
          if (message === undefined) continue;
          for (const handler of [...this.handlers]) await handler(message);
        }
      } catch (error) {
        if (!this.running) return;
        this.options.log?.(`telegram: 轮询失败 ${error instanceof Error ? error.message : String(error)}`);
        await sleep(3_000);
      }
    }
  }

  private async call<T>(method: string, payload: Record<string, unknown> = {}): Promise<T> {
    // 不用 AbortSignal.timeout：它的定时器请求结束也不释放，长轮询每轮都留一个，进程退不出去
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 40_000);
    try {
      const response = await this.fetchImpl(`${this.apiBase}/bot${this.options.token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const body = (await response.json()) as TelegramResponse<T>;
      if (body.ok !== true) {
        throw new Error(`telegram ${method} 失败：${body.description ?? response.status}`);
      }
      return body.result as T;
    } finally {
      clearTimeout(timer);
    }
  }
}
