import type { ChatType, Message, OutgoingMessage } from '../../core/types.js';
import type { MessageHandler, TransportPort } from '../../ports/transport.js';
import { fromOneBotEvent, quotedExcerpt, replyIdOf, toOneBotAction } from './map.js';
import { wsEndpoint } from './endpoint.js';

/** 只依赖这几个方法，方便注入假 WebSocket 做测试。 */
export interface WebSocketLike {
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

export interface OneBotTransportOptions {
  url: string;
  accessToken?: string;
  createSocket?: WebSocketFactory;
  now?: () => Date;
  /** 断线重连间隔，0 表示不重连（测试用） */
  reconnectDelayMs?: number;
  /** 查询被引用消息（get_msg）的超时，默认 3 秒 */
  requestTimeoutMs?: number;
}

function defaultFactory(url: string): WebSocketLike {
  const Ctor = (globalThis as unknown as { WebSocket?: new (url: string) => WebSocketLike }).WebSocket;
  if (Ctor === undefined) throw new Error('当前 Node 运行时没有内置 WebSocket');
  return new Ctor(url);
}

/**
 * NapCat / SnowLuma 的 OneBot v11 WebSocket 适配器。
 * 协议解析在 map.ts，这里只负责连接、重连与收发。
 */
export class OneBotTransport implements TransportPort {
  readonly name = 'onebot';
  readonly channel = 'qq' as const;

  private socket: WebSocketLike | undefined;
  private handlers: MessageHandler[] = [];
  private closed = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private openedAt: number | undefined;
  /** 连续重连次数：指数退避，避免 QQ 掉线时每 3 秒刷一屏日志 */
  private retries = 0;
  /** echo -> 回调；NapCat 的 API 响应带 echo，用来做一次请求/响应 */
  private readonly pending = new Map<string, (payload: unknown) => void>();
  private sequence = 0;

  constructor(private readonly options: OneBotTransportOptions) {}

  private endpoint(): string {
    return wsEndpoint({ url: this.options.url, accessToken: this.options.accessToken });
  }

  async start(): Promise<void> {
    this.closed = false;
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;
    const factory = this.options.createSocket ?? defaultFactory;
    const socket = factory(this.endpoint());
    this.socket = socket;

    socket.addEventListener('open', () => {
      this.openedAt = Date.now();
      console.log('[onebot] connected:', this.options.url);
    });
    socket.addEventListener('message', (event) => {
      void this.onFrame(event);
    });
    socket.addEventListener('close', () => {
      console.warn('[onebot] closed:', this.options.url);
      this.socket = undefined;
      if (this.closed) return;
      if (this.options.reconnectDelayMs === 0) return;
      // 连上不到 30 秒又断，说明不是真连上（比如 QQ 没登录），别重置退避
      if (this.openedAt !== undefined && Date.now() - this.openedAt >= 30_000) this.retries = 0;
      this.openedAt = undefined;
      const base = this.options.reconnectDelayMs ?? 3000;
      const delay = Math.min(base * 2 ** Math.min(this.retries, 4), 60_000);
      this.retries += 1;
      this.timer = setTimeout(() => this.connect(), delay);
      if (this.retries === 1 || this.retries % 10 === 0) {
        console.warn(`[onebot] 重连第 ${this.retries} 次，${Math.round(delay / 1000)} 秒后重试`);
      }
    });
    socket.addEventListener('error', (event) => {
      const message = typeof event === 'object' && event !== null && 'message' in event ? String((event as { message?: unknown }).message) : 'unknown';
      console.error('[onebot] error:', message);
    });
  }

  private async onFrame(event: unknown): Promise<void> {
    const frame = typeof event === 'object' && event !== null ? (event as { data?: unknown }) : undefined;
    if (typeof frame?.data !== 'string') return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(frame.data);
    } catch {
      return;
    }

    const record = parsed as { echo?: unknown };
    if (typeof record.echo === 'string') {
      const resolve = this.pending.get(record.echo);
      if (resolve !== undefined) {
        this.pending.delete(record.echo);
        resolve(parsed);
      }
      return;
    }

    const message = fromOneBotEvent(parsed, this.options.now !== undefined ? { now: this.options.now } : {});
    if (message === null) return;

    // 引用回复只带被引用消息的 id，正文要回查一次，否则模型只看到「这是啥」。
    const quoteId = replyIdOf(parsed);
    const enriched = quoteId === undefined ? message : await this.withQuote(message, quoteId);

    for (const handler of [...this.handlers]) {
      await handler(enriched);
    }
  }

  /**
   * 把「引用了谁、说了什么」补进正文。
   *
   * 放在正文**后面**：上下文每条只保留头 90 个字，引用原文放前面会把主人真正
   * 说的那句（比如「这是啥」）挤掉；放后面则先保住正文。
   */
  private async withQuote(message: Message, id: string): Promise<Message> {
    const excerpt = quotedExcerpt(await this.request('get_msg', { message_id: id }));
    if (excerpt === undefined) return message;
    const quoted = excerpt.text.slice(0, 60);
    const tail = excerpt.who === undefined ? `[引用：${quoted}]` : `[引用 ${excerpt.who}：${quoted}]`;
    const body = message.text.trim();
    return { ...message, text: body.length === 0 ? tail : `${body} ${tail}` };
  }

  /** 一次 OneBot API 调用；超时或没连上都返回 undefined，绝不挡住消息处理。 */
  private request(action: string, params: Record<string, unknown>): Promise<unknown | undefined> {
    const socket = this.socket;
    if (socket === undefined) return Promise.resolve(undefined);
    const echo = `r${++this.sequence}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(echo);
        resolve(undefined);
      }, this.options.requestTimeoutMs ?? 3_000);
      this.pending.set(echo, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
      try {
        socket.send(JSON.stringify({ action, params, echo }));
      } catch {
        clearTimeout(timer);
        this.pending.delete(echo);
        resolve(undefined);
      }
    });
  }

  async send(message: OutgoingMessage): Promise<void> {
    const socket = this.socket;
    if (socket === undefined) throw new Error('OneBot 未连接，消息未发送');
    socket.send(JSON.stringify(toOneBotAction(message)));
  }

  /**
   * 「正在输入」。NapCat 的 set_input_status 只对 C2C 私聊生效，
   * 群里调用是白发一次注定失败的请求，所以直接跳过。
   */
  async setTyping(chatId: string, chatType: ChatType, typing: boolean): Promise<void> {
    if (chatType !== 'private') return;
    await this.request('set_input_status', { user_id: chatId, event_type: typing ? 1 : 2 });
  }

  /** 设置账号在线状态；失败由调用方决定要不要重试。 */
  async setOnlineStatus(status: number): Promise<void> {
    await this.request('set_online_status', { status });
  }

  onMessage(handler: MessageHandler): () => void {
    this.handlers.push(handler);
    return () => {
      const index = this.handlers.indexOf(handler);
      if (index >= 0) this.handlers.splice(index, 1);
    };
  }

  async stop(): Promise<void> {
    this.closed = true;
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.socket?.close();
    this.socket = undefined;
  }
}

export type { Message };
