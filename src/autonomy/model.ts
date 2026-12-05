import type { Usage } from '../core/types.js';

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

export interface ToolChatResult {
  content: string;
  toolCalls: ToolCall[];
  usage: Usage;
}

export interface ToolModel {
  chat(messages: readonly ChatMessage[], tools: readonly unknown[]): Promise<ToolChatResult>;
}

export interface OpenAIToolModelOptions {
  baseUrl: string;
  model: string;
  apiKey: string;
  pricePerMillion?: { input: number; output: number; cacheHitInput?: number };
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface RawResponse {
  choices?: Array<{
    message?: {
      content?: string;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_cache_hit_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
}

/** DeepSeek / OpenAI 兼容的 function calling 客户端。 */
export class OpenAIToolModel implements ToolModel {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: OpenAIToolModelOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async chat(messages: readonly ChatMessage[], tools: readonly unknown[]): Promise<ToolChatResult> {
    const response = await this.fetchImpl(`${this.options.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.options.apiKey}`,
      },
      body: JSON.stringify({
        model: this.options.model,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.3,
      }),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 120_000),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`模型请求失败 HTTP ${response.status}: ${body.slice(0, 300)}`);
    }

    const data = (await response.json()) as RawResponse;
    const message = data.choices?.[0]?.message;
    const toolCalls: ToolCall[] = (message?.tool_calls ?? [])
      .map((call) => ({
        id: call.id ?? `call_${Math.random().toString(36).slice(2)}`,
        name: call.function?.name ?? '',
        arguments: call.function?.arguments ?? '{}',
      }))
      .filter((call) => call.name.length > 0);

    const promptTokens = data.usage?.prompt_tokens ?? 0;
    const completionTokens = data.usage?.completion_tokens ?? 0;
    const cachedPromptTokens = Math.min(
      promptTokens,
      data.usage?.prompt_cache_hit_tokens ?? data.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    );
    const price = this.options.pricePerMillion ?? { input: 2, output: 8 };
    const missTokens = Math.max(0, promptTokens - cachedPromptTokens);
    const costCny =
      (missTokens / 1_000_000) * price.input +
      (cachedPromptTokens / 1_000_000) * (price.cacheHitInput ?? price.input) +
      (completionTokens / 1_000_000) * price.output;

    return {
      content: message?.content ?? '',
      toolCalls,
      usage: {
        promptTokens,
        completionTokens,
        costCny,
        ...(cachedPromptTokens > 0 ? { cachedPromptTokens } : {}),
      },
    };
  }
}
