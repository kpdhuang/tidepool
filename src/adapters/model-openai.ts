import type { ModelPort, ModelRequest, ModelResult } from '../ports/model.js';
import { traceModelUsage } from '../telemetry/trace.js';

/** 采样参数：中转站的模型要求可能不同（有的只接受 temperature=1，有的不认 frequency_penalty）。 */
export interface ModelSamplingParams {
  temperature?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  /** 推理强度（GPT-6 系/中转站支持）：low / medium / high / xhigh */
  reasoningEffort?: 'low' | 'medium' | 'high' | 'xhigh';
  /** DeepSeek 思考模式开关（不传用服务端默认，flash 默认开） */
  thinking?: 'enabled' | 'disabled';
}

export interface OpenAIModelOptions {
  /** 例如 https://api.deepseek.com */
  baseUrl: string;
  model: string;
  apiKey: string;
  /** 每百万 token 的人民币价格，用于记账；不传则记 0 */
  pricePerMillion?: { input: number; output: number; cacheHitInput?: number };
  params?: ModelSamplingParams;
  timeoutMs?: number;
  /** 人类可读的模型名（默认用 model 字段） */
  label?: string;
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
  readonly label: string;

  constructor(private readonly options: OpenAIModelOptions) {
    this.name = `openai:${options.model}`;
    this.label = options.label ?? options.model;
  }

  async complete(request: ModelRequest): Promise<ModelResult> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const base = this.options.baseUrl.replace(/\/+$/, '');
    const call = async (): Promise<ChatCompletionResponse> => {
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
          temperature: this.options.params?.temperature ?? 0.85,
          frequency_penalty: this.options.params?.frequencyPenalty ?? 0.3,
          presence_penalty: this.options.params?.presencePenalty ?? 0.2,
          ...(this.options.params?.reasoningEffort !== undefined
            ? { reasoning_effort: this.options.params.reasoningEffort }
            : {}),
          ...(this.options.params?.thinking !== undefined
            ? { thinking: { type: this.options.params.thinking } }
            : {}),
          stream: false,
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 60_000),
      });
      if (!response.ok) {
        const error = new Error(`模型接口返回 HTTP ${response.status}`) as Error & { status?: number };
        error.status = response.status;
        throw error;
      }
      return (await response.json()) as ChatCompletionResponse;
    };
    // 网络瞬断/网关 5xx 重试一次；4xx 不重试（重试也没用，还多花钱）
    let data: ChatCompletionResponse | undefined;
    let lastError: unknown;
    let attempts = 0;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        attempts += 1;
        data = await call();
        break;
      } catch (error) {
        lastError = error;
        const status = (error as { status?: number }).status;
        const retryable = status === undefined || [429, 500, 502, 503, 504].includes(status);
        if (attempt === 1 || !retryable) throw error;
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
    if (data === undefined) throw lastError instanceof Error ? lastError : new Error('模型调用失败');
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

    const usage = {
      promptTokens,
      completionTokens,
      costCny,
      ...(cachedPromptTokens > 0 ? { cachedPromptTokens } : {}),
    };
    traceModelUsage(usage, attempts);
    return { text, usage };
  }
}
