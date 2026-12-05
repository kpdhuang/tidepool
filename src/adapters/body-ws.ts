/**
 * WebSocket 身体适配器：地瓜派（RDK）上的网关进程可以监听这个口，
 * 把消息翻成 ROS 2 topic 或串口帧。行为层完全不知道 ROS 的存在。
 *
 * 线格式就是 body-contract 里那套：身体先发 hello，之后一问一答 + 事件流。
 */
import { nextCommandId, parseAck, parseEvent, parseHello, serializeCommand } from '../core/body-contract.js';
import type { BodyAck, BodyCommand, BodyEvent, BodyHello, BodyPort } from '../ports/body.js';

export interface WsBodyOptions {
  url: string;
  /** 等 hello 的超时 */
  connectTimeoutMs?: number;
  /** 等 ack 的超时 */
  ackTimeoutMs?: number;
}

interface Pending {
  resolve: (ack: BodyAck) => void;
  timer: NodeJS.Timeout;
}

export class WsBody implements BodyPort {
  private socket: WebSocket | undefined;
  private helloValue: BodyHello | undefined;
  private handlers = new Set<(event: BodyEvent) => void>();
  private pending = new Map<string, Pending>();
  private seq = 0;
  private closed = false;

  constructor(private readonly options: WsBodyOptions) {}

  get hello(): BodyHello | undefined {
    return this.helloValue;
  }

  async connect(): Promise<BodyHello> {
    const timeoutMs = this.options.connectTimeoutMs ?? 5_000;
    const socket = new WebSocket(this.options.url);
    this.socket = socket;

    const hello = await new Promise<BodyHello>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`握手超时：${timeoutMs}ms 内没收到 hello`));
      }, timeoutMs);
      timer.unref?.();

      const finish = (value: BodyHello | undefined): void => {
        clearTimeout(timer);
        if (value === undefined) reject(new Error('身体发来的 hello 不合法'));
        else resolve(value);
      };

      socket.addEventListener('message', (event: MessageEvent) => {
        if (this.helloValue !== undefined) return;
        let raw: unknown;
        try {
          raw = JSON.parse(String(event.data));
        } catch {
          return;
        }
        finish(parseHello(raw));
      });

      socket.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error(`连接失败：${this.options.url}`));
      });

      socket.addEventListener('close', () => {
        if (this.helloValue !== undefined) return;
        clearTimeout(timer);
        reject(new Error('连接在握手前关闭'));
      });
    });

    this.helloValue = hello;
    socket.addEventListener('message', (event: MessageEvent) => this.onFrame(String(event.data)));
    socket.addEventListener('close', () => this.failPending('disconnected'));
    return hello;
  }

  async send(command: BodyCommand): Promise<BodyAck> {
    const socket = this.socket;
    if (socket === undefined || this.closed) return { id: 'n/a', ok: false, why: 'not-connected' };

    const id = nextCommandId('ws', ++this.seq);
    const ackTimeoutMs = this.options.ackTimeoutMs ?? 2_000;
    return new Promise<BodyAck>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ id, ok: false, why: 'timeout' });
      }, ackTimeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, timer });
      try {
        socket.send(JSON.stringify(serializeCommand(id, command)));
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ id, ok: false, why: 'send-failed' });
      }
    });
  }

  onEvent(handler: (event: BodyEvent) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    this.socket?.close();
    this.socket = undefined;
    this.failPending('closed');
    this.handlers.clear();
  }

  private onFrame(text: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return;
    }
    const ack = parseAck(raw);
    if (ack !== undefined) {
      const entry = this.pending.get(ack.id);
      if (entry !== undefined) {
        clearTimeout(entry.timer);
        this.pending.delete(ack.id);
        entry.resolve(ack);
      }
      return;
    }
    const event = parseEvent(raw);
    if (event !== undefined) {
      for (const handler of this.handlers) handler(event);
    }
  }

  private failPending(why: string): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.resolve({ id, ok: false, why });
    }
    this.pending.clear();
  }
}
