import type { ModelPort, ModelRequest, ModelResult } from '../ports/model.js';

/**
 * 确定性假模型：不联网、不花钱，用于回放与单测。
 * 它记录每次请求，方便断言「路由确实没把群聊送去大模型」。
 */
export class FakeModel implements ModelPort {
  readonly name = 'fake';
  readonly requests: ModelRequest[] = [];

  private readonly costPerToken = 2e-6;

  async complete(request: ModelRequest): Promise<ModelResult> {
    this.requests.push(request);
    const last = request.messages[request.messages.length - 1];
    const input = last?.content ?? '';
    const text = `[fake] 收到：${input.slice(0, 40)}`;
    const promptTokens = request.messages.reduce((sum, m) => sum + m.content.length, 0);
    const completionTokens = text.length;
    return {
      text,
      usage: {
        promptTokens,
        completionTokens,
        costCny: (promptTokens + completionTokens) * this.costPerToken,
      },
    };
  }
}
