/**
 * 消息调度：同一会话严格串行，不同会话可以并行（上限 maxConcurrent）。
 * 优先级数字小的先跑（私聊 0 < 活跃群 1 < 其它群 2）。
 *
 * 为什么不是全局串行：一条消息的投递里可能含着 chat-gap 等待（最长几分钟），
 * 全局串行时这个等待会把整个机器人堵住——群聊在等间隔，私聊就跟着一起沉默。
 * 反过来，同一会话并行会打乱问答顺序，所以按 chatId 串行。
 */
export interface SerialTask {
  chatId: string;
  priority: number;
  task: () => Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
  seq: number;
}

export class SerialScheduler {
  private items: SerialTask[] = [];
  private readonly inflight = new Set<string>();
  private active = 0;
  private seq = 0;

  constructor(private readonly maxConcurrent = 3) {}

  enqueue(chatId: string, priority: number, task: () => Promise<void>): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.items.push({ chatId, priority, task, resolve, reject, seq: this.seq++ });
      this.items.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      this.pump();
    });
  }

  /** 取队里优先级最高的、且该会话当前没在跑的任务。 */
  private pump(): void {
    // 私聊保留通道：priority 0 不受并发上限约束，永远立刻起跑。
    for (;;) {
      const index = this.items.findIndex((item) => item.priority === 0 && !this.inflight.has(item.chatId));
      if (index < 0) break;
      this.start(index);
    }
    while (this.active < this.maxConcurrent) {
      const index = this.items.findIndex((item) => !this.inflight.has(item.chatId));
      if (index < 0) return;
      this.start(index);
    }
  }

  private start(index: number): void {
    const [item] = this.items.splice(index, 1);
    if (item === undefined) return;
    this.active += 1;
    this.inflight.add(item.chatId);
    void this.execute(item);
  }

  private async execute(item: SerialTask): Promise<void> {
    try {
      await item.task();
      item.resolve();
    } catch (error) {
      console.error('[scheduler] 任务失败:', error);
      item.reject(error);
    } finally {
      this.active -= 1;
      this.inflight.delete(item.chatId);
      this.pump();
    }
  }

  async idle(): Promise<void> {
    while (this.active > 0 || this.items.length > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    }
  }
}
