import type { Message, OutgoingMessage } from '../../core/types.js';
import type { MessageHandler, TransportPort } from '../../ports/transport.js';
import { fromOneBotEvent, toOneBotAction } from './map.js';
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

  private socket: WebSocketLike | undefined;
  private handlers: MessageHandler[] = [];
  private closed = true;
  private timer: ReturnType<typeof setTimeout> | undefined;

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
      console.log('[onebot] connected:', this.options.url);
    });
    socket.addEventListener('message', (event) => {
      void this.onFrame(event);
    });
    socket.addEventListener('close', () => {
      console.warn('[onebot] closed:', this.options.url);
      this.socket = undefined;
      if (this.closed) return;
      const delay = this.options.reconnectDelayMs ?? 3000;
      if (delay > 0) {
        this.timer = setTimeout(() => this.connect(), delay);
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

    const message = fromOneBotEvent(parsed, this.options.now !== undefined ? { now: this.options.now } : {});
    if (message === null) return;

    for (const handler of [...this.handlers]) {
      await handler(message);
    }
  }

  async send(message: OutgoingMessage): Promise<void> {
    const socket = this.socket;
    if (socket === undefined) throw new Error('OneBot 未连接，消息未发送');
    socket.send(JSON.stringify(toOneBotAction(message)));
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
