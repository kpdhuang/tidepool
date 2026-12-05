import { newId } from '../core/ids.js';
import type { Message, Usage } from '../core/types.js';
import type { AutonomyResult } from '../autonomy/loop.js';
import type { ClockPort } from '../ports/clock.js';
import type { TransportPort } from '../ports/transport.js';

export interface DoTaskDeps {
  transport: TransportPort;
  clock: ClockPort;
  autonomy?: (task: string) => Promise<AutonomyResult>;
  /** 发出去之后回填短期上下文，不然她下一轮会忘了自己说过什么 */
  onSent?: (text: string) => void;
}

export interface DoTaskResult {
  startedAt: string;
  text: string;
  usage: Usage;
  steps: number;
}

/**
 * `!do <任务>`：先回一句「行，我去弄」，跑完再把结果发回来。
 * 记账交给调用方，这里只管跑和回话。
 */
export async function runDoTask(
  deps: DoTaskDeps,
  message: Message,
  task: string,
): Promise<DoTaskResult | null> {
  if (task.length === 0) {
    const usageText = '用法：!do <任务>';
    await deps.transport.send({
      chatType: message.chatType,
      chatId: message.chatId,
      text: usageText,
    });
    deps.onSent?.(usageText);
    return null;
  }

  const startedAt = deps.clock.now().toISOString();
  await deps.transport.send({
    chatType: message.chatType,
    chatId: message.chatId,
    text: '行，我去弄。',
  });
  deps.onSent?.('行，我去弄。');

  let result: AutonomyResult;
  try {
    result =
      deps.autonomy !== undefined
        ? await deps.autonomy(task)
        : {
            text: '自主模块未配置。',
            steps: 0,
            usage: { promptTokens: 0, completionTokens: 0, costCny: 0 },
          };
  } catch (error) {
    result = {
      text: `没弄成：${error instanceof Error ? error.message : String(error)}`,
      steps: 0,
      usage: { promptTokens: 0, completionTokens: 0, costCny: 0 },
    };
  }

  await deps.transport.send({
    chatType: message.chatType,
    chatId: message.chatId,
    text: result.text,
  });
  deps.onSent?.(result.text);

  return { startedAt, text: result.text, usage: result.usage, steps: result.steps };
}

/** 生成一个可记账的 turn id（和 Agent 的 Turn 约定一致）。 */
export function newTurnId(): string {
  return newId('turn');
}
