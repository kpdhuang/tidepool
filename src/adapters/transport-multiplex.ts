/**
 * 多条通道挂在同一个 Agent 上：入站标记来源，出站按 channel 路由回原平台。
 *
 * 想加一个新平台只需要写一个 TransportPort 实现，然后在这里挂上去；
 * 行为层（策略、记忆、分寸）完全不知道有几条通道。
 */
import type { Channel, ChatType, OutgoingMessage } from '../core/types.js';
import type { MessageHandler, TransportPort } from '../ports/transport.js';

export class MultiplexTransport implements TransportPort {
  readonly name = 'multiplex';
  private readonly byChannel = new Map<Channel, TransportPort>();

  constructor(private readonly transports: readonly TransportPort[]) {
    for (const transport of transports) {
      if (transport.channel !== undefined && !this.byChannel.has(transport.channel)) {
        this.byChannel.set(transport.channel, transport);
      }
    }
  }

  async start(): Promise<void> {
    for (const transport of this.transports) await transport.start();
  }

  async stop(): Promise<void> {
    for (const transport of this.transports) await transport.stop();
  }

  async send(message: OutgoingMessage): Promise<void> {
    const target =
      (message.channel !== undefined ? this.byChannel.get(message.channel) : undefined) ?? this.transports[0];
    if (target === undefined) throw new Error('没有可用通道');
    await target.send(message);
  }

  onMessage(handler: MessageHandler): () => void {
    const offs = this.transports.map((transport) =>
      transport.onMessage((message) =>
        handler(transport.channel === undefined ? message : { ...message, channel: transport.channel }),
      ),
    );
    return () => {
      for (const off of offs) off();
    };
  }

  async setTyping(chatId: string, chatType: ChatType, typing: boolean): Promise<void> {
    const target = this.byChannel.get('qq') ?? this.transports[0];
    await target?.setTyping?.(chatId, chatType, typing);
  }

  async setOnlineStatus(status: number): Promise<void> {
    for (const transport of this.transports) {
      if (transport.setOnlineStatus !== undefined) {
        await transport.setOnlineStatus(status);
        return;
      }
    }
  }
}
