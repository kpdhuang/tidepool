import type { Capability, Usage } from '../core/types.js';

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ModelRequest {
  messages: ModelMessage[];
  /** 本轮允许的最大输出 token */
  budgetTokens: number;
  capability: Capability;
}

export interface ModelResult {
  text: string;
  usage: Usage;
}

/**
 * 模型端口。DSH / Ollama / fake 都实现它。
 * 路由（选哪个模型）在 app 层，不在适配器里。
 */
export interface ModelPort {
  readonly name: string;
  /** 人类可读的模型名（记账/排查用）；不传就用 name */
  readonly label?: string;
  complete(request: ModelRequest): Promise<ModelResult>;
}
