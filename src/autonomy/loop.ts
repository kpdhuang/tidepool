import type { Usage } from '../core/types.js';
import type { AuditLog } from './audit.js';
import type { ChatMessage, ToolModel } from './model.js';
import type { ToolRuntime } from './tools.js';

export interface AutonomyOptions {
  model: ToolModel;
  tools: ToolRuntime;
  system: string;
  maxSteps?: number;
  maxCostCny?: number;
  audit?: AuditLog;
}

export interface AutonomyResult {
  text: string;
  steps: number;
  usage: Usage;
}

const DEFAULT_SYSTEM = [
  '你是这个群友，这台旧 Linux 小主机的居民。你可以用工具维护自己，但必须遵守：',
  '- 不读/不写 .env、config/tidepool.json、QQ 数据、data/memory.json、~/.ssh。',
  '- 不改 sudoers/sshd/UFW/netplan/systemd 单元；需要就停下来告诉主人。',
  '- 改代码前先读、改完跑 npm test；失败就停，不要硬推。',
  '- 一次只做一小步，拿到工具结果先判断再继续，不重复读同一文件。',
  '- 不执行破坏性命令，不把聊天/图片/密钥发到外部。',
  '- 说话短，先做事后汇报；不要长篇解释。',
].join('\n');

function sumUsage(total: Usage, add: Usage): Usage {
  return {
    promptTokens: total.promptTokens + add.promptTokens,
    completionTokens: total.completionTokens + add.completionTokens,
    costCny: total.costCny + add.costCny,
  };
}

/**
 * 最小自主循环：模型 → 工具 → 观察 → 模型，最多 N 步。
 * 预算/步数到顶就停，返回当前结论。
 */
export async function runAutonomy(task: string, options: AutonomyOptions): Promise<AutonomyResult> {
  const maxSteps = Math.min(12, Math.max(1, options.maxSteps ?? 8));
  const maxCost = options.maxCostCny ?? 0.05;
  const messages: ChatMessage[] = [
    { role: 'system', content: `${DEFAULT_SYSTEM}\n\n${options.system}` },
    { role: 'user', content: task },
  ];

  let usage: Usage = { promptTokens: 0, completionTokens: 0, costCny: 0 };
  let steps = 0;
  let lastText = '';

  await options.audit?.append({
    actor: 'fish',
    tool: 'autonomy.start',
    args: { task: task.slice(0, 500) },
    decision: 'allow',
    reason: 'start',
  });

  for (steps = 1; steps <= maxSteps; steps += 1) {
    const result = await options.model.chat(messages, options.tools.definitions());
    usage = sumUsage(usage, result.usage);
    lastText = result.content.trim();

    if (result.toolCalls.length === 0) {
      await options.audit?.append({
        actor: 'fish',
        tool: 'autonomy.finish',
        args: { steps, costCny: usage.costCny },
        decision: 'allow',
        reason: 'done',
      });
      return { text: lastText, steps, usage };
    }

    messages.push({
      role: 'assistant',
      content: result.content,
      tool_calls: result.toolCalls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: { name: call.name, arguments: call.arguments },
      })),
    });

    for (const call of result.toolCalls) {
      let parsed: unknown = {};
      try {
        parsed = call.arguments.trim().length > 0 ? JSON.parse(call.arguments) : {};
      } catch {
        parsed = {};
      }
      const outcome = await options.tools.call(call.name, parsed);
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: outcome.ok ? outcome.output : `工具失败：${outcome.output}`,
      });
    }

    if (usage.costCny > maxCost) {
      await options.audit?.append({
        actor: 'fish',
        tool: 'autonomy.budget',
        args: { steps, costCny: usage.costCny },
        decision: 'deny',
        reason: '预算到顶',
      });
      return { text: `预算到顶，先停。\n${lastText}`, steps, usage };
    }
  }

  return { text: `步数到顶（${maxSteps}），先停。\n${lastText}`, steps: maxSteps, usage };
}
