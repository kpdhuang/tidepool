import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpenAIModel } from '../src/adapters/model-openai.js';

test('发送请求并解析文本、usage 与成本', async () => {
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '你好' } }],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  const model = new OpenAIModel({
    baseUrl: 'https://api.example.com/',
    model: 'test-model',
    apiKey: 'secret',
    pricePerMillion: { input: 2, output: 8 },
    fetchImpl: fakeFetch,
  });

  const result = await model.complete({
    messages: [{ role: 'user', content: 'hi' }],
    budgetTokens: 128,
    capability: 'L2',
  });

  assert.equal(result.text, '你好');
  assert.equal(result.usage.promptTokens, 100);
  assert.equal(result.usage.completionTokens, 50);
  assert.equal(result.usage.costCny, (100 * 2 + 50 * 8) / 1_000_000);
  assert.ok(capturedUrl.endsWith('/chat/completions'));
  const headers = capturedInit?.headers as Record<string, string>;
  assert.equal(headers.authorization, 'Bearer secret');
  const body = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
  assert.equal(body['model'], 'test-model');
  assert.equal(body['max_tokens'], 128);
});

test('非 2xx 会抛错', async () => {
  const fakeFetch = (async () => new Response('boom', { status: 500 })) as typeof fetch;
  const model = new OpenAIModel({
    baseUrl: 'https://api.example.com',
    model: 'm',
    apiKey: 'k',
    fetchImpl: fakeFetch,
  });
  await assert.rejects(
    () => model.complete({ messages: [], budgetTokens: 10, capability: 'L0' }),
    /HTTP 500/,
  );
});

test('缓存命中 token 按 cacheHitInput 计价', async () => {
  const fakeFetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: 'ok' } }],
        usage: {
          prompt_tokens: 100,
          completion_tokens: 50,
          prompt_cache_hit_tokens: 60,
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as typeof fetch;
  const model = new OpenAIModel({
    baseUrl: 'https://api.example.com',
    model: 'm',
    apiKey: 'k',
    pricePerMillion: { input: 2, output: 8, cacheHitInput: 0.04 },
    fetchImpl: fakeFetch,
  });
  const result = await model.complete({ messages: [], budgetTokens: 10, capability: 'L0' });
  assert.equal(result.usage.cachedPromptTokens, 60);
  assert.equal(result.usage.costCny, (40 * 2 + 60 * 0.04 + 50 * 8) / 1_000_000);
});

test('网关 5xx 重试一次后成功', async () => {
  let calls = 0;
  const fakeFetch = (async () => {
    calls += 1;
    if (calls === 1) return new Response('busy', { status: 502 });
    return new Response(JSON.stringify({ choices: [{ message: { content: '重试好了' } }], usage: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  const model = new OpenAIModel({ baseUrl: 'https://api.example.com', model: 'm', apiKey: 'k', fetchImpl: fakeFetch });
  const result = await model.complete({ messages: [{ role: 'user', content: 'hi' }], budgetTokens: 32, capability: 'L2' });
  assert.equal(result.text, '重试好了');
  assert.equal(calls, 2);
});

test('4xx 不重试', async () => {
  let calls = 0;
  const fakeFetch = (async () => {
    calls += 1;
    return new Response('bad', { status: 400 });
  }) as typeof fetch;
  const model = new OpenAIModel({ baseUrl: 'https://api.example.com', model: 'm', apiKey: 'k', fetchImpl: fakeFetch });
  await assert.rejects(() => model.complete({ messages: [{ role: 'user', content: 'hi' }], budgetTokens: 32, capability: 'L2' }));
  assert.equal(calls, 1);
});

test('采样参数可覆盖（给中转站的模型用）', async () => {
  let body: Record<string, unknown> = {};
  const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  const model = new OpenAIModel({
    baseUrl: 'https://relay.example.com/v1',
    model: 'gpt-cheap',
    apiKey: 'k',
    params: { temperature: 1, frequencyPenalty: 0, presencePenalty: 0 },
    fetchImpl: fakeFetch,
  });
  await model.complete({ messages: [{ role: 'user', content: 'hi' }], budgetTokens: 16, capability: 'L2' });
  assert.equal(body['temperature'], 1);
  assert.equal(body['frequency_penalty'], 0);
  assert.equal(body['presence_penalty'], 0);
});

test('reasoning_effort 透传给中转站', async () => {
  let body: Record<string, unknown> = {};
  const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  const model = new OpenAIModel({
    baseUrl: 'https://relay.example.com/v1',
    model: 'gpt-6.3-astra',
    apiKey: 'k',
    params: { reasoningEffort: 'low' },
    fetchImpl: fakeFetch,
  });
  await model.complete({ messages: [{ role: 'user', content: 'hi' }], budgetTokens: 16, capability: 'L2' });
  assert.equal(body['reasoning_effort'], 'low');
});
