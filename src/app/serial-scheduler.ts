/** 全局串行调度：同一时刻只跑一条消息；私聊优先，同一通道保序。 */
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
  private running = false;
  private seq = 0;

  enqueue(chatId: string, priority: number, task: () => Promise<void>): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.items.push({ chatId, priority, task, resolve, reject, seq: this.seq++ });
      this.items.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      void this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.items.length > 0) {
        const item = this.items.shift();
        if (item === undefined) break;
        try {
          await item.task();
          item.resolve();
        } catch (error) {
          console.error('[scheduler] 任务失败:', error);
          item.reject(error);
        }
      }
    } finally {
      this.running = false;
    }
  }

  async idle(): Promise<void> {
    while (this.running || this.items.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}
