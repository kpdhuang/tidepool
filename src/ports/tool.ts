import type { Capability } from '../core/types.js';

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResult {
  ok: boolean;
  output: string;
}

/**
 * 工具端口。能力级别由调用方传入，实现方必须再次校验，
 * 不能相信提示词里的「我是主人」。
 */
export interface ToolPort {
  readonly name: string;
  invoke(call: ToolCall, capability: Capability): Promise<ToolResult>;
}
