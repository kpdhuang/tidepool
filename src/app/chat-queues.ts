/**
 * 按会话排队：同一个会话保持顺序，不同会话可以并行。
 * 识图/模型慢的时候，不会把整个群里所有会话都堵在一条队列上。
 */
export class ChatQueues {
  private readonly tails = new Map<string, Promise<void>>();
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly maxConcurrent = 2) {}

  run(chatId: string, task: () => Promise<void>): Promise<void> {
    const previous = this.tails.get(chatId) ?? Promise.resolve();
    const next = previous
      .then(() => this.limited(task))
      .catch((error: unknown) => {
        console.error('[agent] 处理消息失败:', error);
      });
    this.tails.set(chatId, next);
    void next.then(() => {
      if (this.tails.get(chatId) === next) this.tails.delete(chatId);
    });
    return next;
  }

  /** 等所有会话跑完（停服、测试用）。 */
  async idle(): Promise<void> {
    await Promise.all([...this.tails.values()]);
  }

  get running(): number {
    return this.active;
  }

  private async limited(task: () => Promise<void>): Promise<void> {
    await this.acquire();
    try {
      await task();
    } finally {
      this.release();
    }
  }

  private async acquire(): Promise<void> {
    while (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.active += 1;
  }

  private release(): void {
    this.active -= 1;
    const next = this.waiting.shift();
    if (next !== undefined) next();
  }
}
