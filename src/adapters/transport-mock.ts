import type { Message, OutgoingMessage } from '../core/types.js';
import type { MessageHandler, TransportPort } from '../ports/transport.js';

/**
 * 离线传输：按顺序回放夹具事件，并记录所有发出的消息。
 * 没有它，所有测试都要连真 QQ。
 */
export class MockTransport implements TransportPort {
  readonly name = 'mock';
  readonly channel = 'mock' as const;
  readonly sent: OutgoingMessage[] = [];

  private readonly handlers: MessageHandler[] = [];
  private readonly events: Message[];
  private started = false;
  private index = 0;

  constructor(events: readonly Message[] = []) {
    this.events = [...events];
  }

  async start(): Promise<void> {
    this.started = true;
  }

  async stop(): Promise<void> {
    this.started = false;
  }

  onMessage(handler: MessageHandler): () => void {
    this.handlers.push(handler);
    return () => {
      const i = this.handlers.indexOf(handler);
      if (i >= 0) this.handlers.splice(i, 1);
    };
  }

  async send(message: OutgoingMessage): Promise<void> {
    this.sent.push(message);
  }

  /** 逐条投递；每条之间让出事件循环，模拟真实到达节奏。 */
  async pump(): Promise<void> {
    if (!this.started) await this.start();
    while (this.index < this.events.length) {
      const event = this.events[this.index];
      this.index += 1;
      if (event === undefined) continue;
      for (const handler of [...this.handlers]) {
        await handler(event);
      }
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
}
