import type { ModelPort, ModelRequest, ModelResult } from '../ports/model.js';

export interface OpenAIModelOptions {
  /** 例如 https://api.deepseek.com */
  baseUrl: string;
  model: string;
  apiKey: string;
  /** 每百万 token 的人民币价格，用于记账；不传则记 0 */
  pricePerMillion?: { input: number; output: number; cacheHitInput?: number };
  timeoutMs?: number;
  /** 注入 fetch，测试用 */
  fetchImpl?: typeof fetch;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: unknown } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_cache_hit_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
}

/**
 * OpenAI 兼容的模型适配器（DeepSeek 官方 API 也走这个协议）。
 * 不依赖 DSH 内部 API，换供应商只改配置。
 */
export class OpenAIModel implements ModelPort {
  readonly name: string;

  constructor(private readonly options: OpenAIModelOptions) {
    this.name = `openai:${options.model}`;
  }

  async complete(request: ModelRequest): Promise<ModelResult> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const base = this.options.baseUrl.replace(/\/+$/, '');
    const response = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.options.apiKey}`,
      },
      body: JSON.stringify({
        model: this.options.model,
        messages: request.messages,
        max_tokens: request.budgetTokens,
        stream: false,
      }),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 60_000),
    });

    if (!response.ok) {
      throw new Error(`模型接口返回 HTTP ${response.status}`);
    }

    const data = (await response.json()) as ChatCompletionResponse;
    const content = data.choices?.[0]?.message?.content;
    const text = typeof content === 'string' ? content : '';
    const promptTokens = data.usage?.prompt_tokens ?? 0;
    const completionTokens = data.usage?.completion_tokens ?? 0;
    const cachedPromptTokens = Math.min(
      promptTokens,
      data.usage?.prompt_cache_hit_tokens ?? data.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    );
    const price = this.options.pricePerMillion;
    const missTokens = Math.max(0, promptTokens - cachedPromptTokens);
    const costCny = price
      ? (missTokens * price.input +
          cachedPromptTokens * (price.cacheHitInput ?? price.input) +
          completionTokens * price.output) /
        1_000_000
      : 0;

    return {
      text,
      usage: {
        promptTokens,
        completionTokens,
        costCny,
        ...(cachedPromptTokens > 0 ? { cachedPromptTokens } : {}),
      },
    };
  }
}
