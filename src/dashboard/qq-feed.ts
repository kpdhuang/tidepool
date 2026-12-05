/** 只读 QQ 聊天流：直接连 NapCat 的 OneBot WebSocket，不落盘。 */
import { wsEndpoint } from '../adapters/onebot/endpoint.js';

export interface ChatMessage {
  at: string;
  from: 'owner' | 'fish';
  text: string;
}

export interface QqSnapshot {
  connected: boolean;
  selfId?: string;
  messages: ChatMessage[];
}

export interface QqFeedOptions {
  url?: string;
  token?: string;
  ownerId: string;
  selfId?: string;
  limit?: number;
  timeoutMs?: number;
  log?: (message: string) => void;
}

interface WireMessage {
  post_type?: string;
  message_type?: string;
  self_id?: number;
  user_id?: number;
  time?: number;
  message?: Array<{ type?: string; data?: Record<string, unknown> }>;
}

function textOf(segments: Array<{ type?: string; data?: Record<string, unknown> }> | undefined): string {
  const parts: string[] = [];
  for (const segment of segments ?? []) {
    const type = segment.type ?? '';
    const data = segment.data ?? {};
    if (type === 'text') parts.push(String(data['text'] ?? ''));
    else if (type === 'image') parts.push('[图片]');
    else if (type === 'face') parts.push('[表情]');
    else if (type === 'at') parts.push('@' + String(data['qq'] ?? ''));
  }
  return parts.join('').replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** NapCat 客户端；只在内存里保留最近若干条主人私聊，页面刷新时顺便拉一次历史。 */
export class QqFeed {
  private socket: WebSocket | undefined;
  private connected = false;
  private pending = new Map<string, (payload: unknown) => void>();
  private messages: ChatMessage[] = [];
  private local: ChatMessage[] = [];
  private sequence = 0;
  private lastRefresh = 0;
  private stopped = false;
  private reconnectTimer: NodeJS.Timeout | undefined;

  private readonly url: string;
  private readonly token: string | undefined;
  private readonly ownerId: string;
  private readonly selfId: string | undefined;
  private readonly limit: number;
  private readonly timeoutMs: number;

  constructor(private readonly options: QqFeedOptions) {
    this.url = options.url ?? 'ws://127.0.0.1:3001';
    this.token = options.token;
    this.ownerId = options.ownerId;
    this.selfId = options.selfId;
    this.limit = options.limit ?? 40;
    this.timeoutMs = options.timeoutMs ?? 1_200;
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer !== undefined) clearTimeout(this.reconnectTimer);
    this.socket?.close();
    this.socket = undefined;
    this.connected = false;
  }

  private log(message: string): void {
    this.options.log?.(message);
  }

  private endpoint(): string {
    return wsEndpoint({ url: this.url, accessToken: this.token });
  }

  private connect(): void {
    if (this.stopped) return;
    try {
      this.socket = new WebSocket(this.endpoint());
    } catch (error) {
      this.log(`[qq] connect failed: ${String(error)}`);
      this.scheduleReconnect();
      return;
    }

    this.socket.onopen = () => {
      this.connected = true;
      this.log('[qq] feed connected');
    };
    this.socket.onmessage = (event: MessageEvent) => {
      this.handle(String(event.data));
    };
    this.socket.onclose = () => {
      this.connected = false;
      this.log('[qq] feed closed');
      this.socket = undefined;
      this.scheduleReconnect();
    };
    this.socket.onerror = () => {
      // onclose 会处理重连
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    if (this.reconnectTimer !== undefined) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), 5_000);
  }

  private handle(raw: string): void {
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return;
    }
    const record = payload as { echo?: string; data?: unknown };
    if (typeof record.echo === 'string') {
      const resolve = this.pending.get(record.echo);
      if (resolve !== undefined) {
        this.pending.delete(record.echo);
        resolve(payload);
      }
      return;
    }
    const wire = payload as WireMessage;
    if (wire.post_type !== 'message' && wire.post_type !== 'message_sent') return;
    if (wire.user_id === undefined || wire.user_id !== Number(this.ownerId)) return;
    const text = textOf(wire.message);
    if (text.length === 0) return;
    const from: ChatMessage['from'] = wire.self_id === wire.user_id ? 'fish' : 'owner';
    this.push({
      at: new Date((wire.time ?? Date.now() / 1000) * 1000).toISOString(),
      from,
      text,
    });
  }

  private push(message: ChatMessage): void {
    const last = this.messages[this.messages.length - 1];
    if (last !== undefined && last.text === message.text && last.at === message.at) return;
    this.messages.push(message);
    if (this.messages.length > this.limit) this.messages = this.messages.slice(-this.limit);
  }

  private request(action: string, params: Record<string, unknown>): Promise<unknown | undefined> {
    const socket = this.socket;
    if (socket === undefined || socket.readyState !== 1) return Promise.resolve(undefined);
    const echo = `q${++this.sequence}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(echo);
        resolve(undefined);
      }, this.timeoutMs);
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

  /** 把面板里「主人说」的那条消息补进缓存（NapCat 历史里没有它）。 */
  appendLocal(text: string): void {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    this.local.push({ at: new Date().toISOString(), from: 'owner', text: trimmed });
    if (this.local.length > 20) this.local = this.local.slice(-20);
  }

  /** 以她身份私聊主人发一条消息；返回是否成功。 */
  async sendPrivate(text: string): Promise<boolean> {
    const reply = await this.request('send_private_msg', {
      user_id: this.ownerId,
      message: [{ type: 'text', data: { text } }],
    });
    const record = reply as { status?: string; retcode?: number } | undefined;
    return record?.status === 'ok' || record?.retcode === 0;
  }

  /** 真正去 NapCat 拉一次历史，更新缓存。 */
  private async refresh(): Promise<void> {
    const reply = await this.request('get_friend_msg_history', {
      user_id: this.ownerId,
      count: 20,
    });
    const body = (reply as { data?: { messages?: WireMessage[] } } | undefined)?.data;
    const history = (body?.messages ?? [])
      .filter((item) => item.time !== undefined && item.message !== undefined)
      .map((item) => ({
        at: new Date((item.time ?? 0) * 1000).toISOString(),
        from: (item.post_type === 'message_sent' || item.self_id === item.user_id
          ? 'fish'
          : 'owner') as ChatMessage['from'],
        text: textOf(item.message),
      }))
      .filter((item) => item.text.length > 0)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

    if (history.length > 0) {
      const merged = [...history, ...this.local].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      this.messages = merged.slice(-this.limit);
    }
  }

  /**
   * 面板每 5 秒拉一次；这里先返回上一次的结果，超过 3 秒就在后台刷新。
   * 冷启动（还没有任何消息）才等一次，保证首屏不是空的。
   */
  async snapshot(): Promise<QqSnapshot> {
    const now = Date.now();
    if (now - this.lastRefresh > 3_000) {
      this.lastRefresh = now;
      const running = this.refresh().catch((error: unknown) => {
        console.warn('[qq] 历史刷新失败:', String(error));
      });
      if (this.messages.length === 0) await running;
    }
    return {
      connected: this.connected,
      selfId: this.selfId,
      messages: this.messages.slice(-this.limit),
    };
  }
}
