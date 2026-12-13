import { bootstrapFromEnv } from '../app/bootstrap.js';

/**
 * 换模型/换中转站前的冒烟测试：用当前配置发一条最小请求，
 * 打印地址、模型、延迟、token 和回复，失败退出码 1。
 *
 *   node dist/src/cli/model-check.js
 *   TIDEPOOL_MODEL_BASE_URL=https://relay.example.com/v1 \
 *   TIDEPOOL_MODEL=gpt-cheap TIDEPOOL_MODEL_KEY=sk-xxx node dist/src/cli/model-check.js
 */
const runtime = await bootstrapFromEnv();
const { config, model } = runtime;
const started = Date.now();

console.log(`[model-check] ${config.model.baseUrl} → ${config.model.model}`);
try {
  const result = await model.complete({
    messages: [{ role: 'user', content: '只回四个字：接口正常' }],
    budgetTokens: 20,
    capability: 'L2',
  });
  const latency = Date.now() - started;
  const price = result.usage.costCny;
  console.log(
    `[model-check] OK ${latency}ms · prompt ${result.usage.promptTokens} · completion ${result.usage.completionTokens}` +
      (price > 0 ? ` · ¥${price.toFixed(6)}` : ' · 未配置价格（记账为 0）'),
  );
  console.log(`[model-check] 回复：${result.text.slice(0, 100)}`);
} catch (error) {
  console.error(`[model-check] 失败：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
