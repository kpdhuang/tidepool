import type { TidepoolConfig } from '../config.js';
import type { Persona } from '../persona/types.js';
import { AuditLog } from './audit.js';
import { runAutonomy, type AutonomyResult } from './loop.js';
import { OpenAIToolModel } from './model.js';
import { ToolRuntime } from './tools.js';

export interface AutonomyRunnerOptions {
  maxSteps?: number;
  maxCostCny?: number;
  auditPath?: string;
  /** 允许模型使用的工具；不传 = 全部。 */
  allowedTools?: readonly string[];
}

export function personaText(persona?: Persona): string {
  if (persona === undefined) return '你是这个群友，这台机器的主人。';
  return [persona.name, ...persona.invariants, persona.modes.assistant].join('\n');
}

/** 装配一个可复用的自主任务执行器：main、CLI、维护定时器共用。 */
export function createAutonomyRunner(
  config: TidepoolConfig,
  system: string,
  options: AutonomyRunnerOptions = {},
): (task: string) => Promise<AutonomyResult> {
  const audit = new AuditLog(options.auditPath ?? `${process.cwd()}/data/audit.jsonl`);
  const tools = new ToolRuntime({ audit, allowedTools: options.allowedTools });
  const model = new OpenAIToolModel({
    baseUrl: config.model.baseUrl,
    model: config.model.model,
    apiKey: config.model.apiKey,
    pricePerMillion: config.model.pricePerMillion,
  });

  return (task: string) =>
    runAutonomy(task, {
      model,
      tools,
      system,
      maxSteps: options.maxSteps ?? 8,
      maxCostCny: options.maxCostCny ?? 0.05,
      audit,
    });
}

export type AutonomyRunner = ReturnType<typeof createAutonomyRunner>;
