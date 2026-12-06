/**
 * 本地试聊：不过 QQ，但和 QQ 私聊共享同一套人格 / 记忆 / 上下文。
 * CLI 和仪表盘都走这里，避免两边各写一份导致「本地记忆和 QQ 不一样」。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Runtime } from '../app/bootstrap.js';
import { MemoryRouter } from '../app/memory-router.js';
import { JsonStorage } from '../adapters/storage-json.js';
import { humanizeReply } from '../app/reply-style.js';
import { collectWebContext } from '../app/web-context.js';
import { buildMemoryRecord } from '../app/memory-write.js';
import { learnFromOwnerTurn } from '../app/memory-learn.js';
import type { Message } from '../core/types.js';
import type { RecentLine } from '../ports/context.js';

export interface LocalChatResult {
  reply: string;
  costCny: number;
}

export class LocalChat {
  private readonly file: string;
  private readonly groupMemory: MemoryRouter;

  constructor(private readonly runtime: Runtime) {
    this.file = join(dirname(runtime.config.storagePath), 'local-chat.json');
    this.groupMemory = new MemoryRouter({
      global: runtime.storage,
      groupDir: runtime.config.paths.groupMemory,
      openStore: (file) => new JsonStorage(file),
    });
  }

  /** 清空本地短期对话（长期记忆不动）。 */
  async reset(): Promise<void> {
    await writeFile(this.file, '[]');
  }

  async chat(text: string): Promise<LocalChatResult> {
    let lines: RecentLine[] = [];
    try {
      lines = JSON.parse(await readFile(this.file, 'utf8')) as RecentLine[];
    } catch {
      lines = [];
    }
    const now = new Date();
    const message: Message = {
      v: 1,
      id: `local_${now.getTime()}`,
      channel: 'qq',
      chatType: 'private',
      chatId: 'local',
      senderId: 'local-owner',
      text,
      mentions: [],
      at: now.toISOString(),
    };
    // 和 QQ 私聊一致：总记忆 + 各群记忆
    const memories = await this.groupMemory.query('local', { limit: 8 }, { allowPrivate: true });
    const webResults = await collectWebContext(text, this.runtime.webSearch);
    const messages = this.runtime.context.build({
      message,
      capability: 'L2',
      memories,
      transcript: lines.slice(-40),
      now,
      senderRole: 'owner',
      ...(webResults !== undefined ? { webResults } : {}),
    });
    const result = await this.runtime.models.resolve('strong').complete({ messages, budgetTokens: 400, capability: 'L2' });
    const reply = humanizeReply(result.text).trim();

    lines = [...lines, { at: now.getTime(), who: '主人', text }, { at: now.getTime() + 1, text: reply }].slice(-40);
    await writeFile(this.file, JSON.stringify(lines, null, 2));

    // 本地试聊也写长期记忆，否则这里聊过的事 QQ 侧永远不会知道
    const turnId = `local_${now.getTime()}`;
    const record = buildMemoryRecord({
      message,
      capability: 'L2',
      memoryText: text,
      imageDescription: '',
      candidates: memories,
      turnId,
      nowIso: now.toISOString(),
      role: 'owner',
    });
    if (record !== null) await this.runtime.storage.append(record);
    await learnFromOwnerTurn(this.runtime.storage, message, now.toISOString()).catch(() => undefined);

    return { reply, costCny: result.usage.costCny };
  }
}
