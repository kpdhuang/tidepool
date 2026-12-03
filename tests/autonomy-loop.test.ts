import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AuditLog } from '../src/autonomy/audit.js';
import { runAutonomy } from '../src/autonomy/loop.js';
import { OpenAIToolModel, type ToolChatResult, type ToolModel } from '../src/autonomy/model.js';
import { ToolRuntime, type ExecFn } from '../src/autonomy/tools.js';

class FakeModel implements ToolModel {
  constructor(private readonly responses: ToolChatResult[]) {}

  async chat(): Promise<ToolChatResult> {
    const next = this.responses.shift();
    if (next === undefined) throw new Error('no more responses');
    return next;
  }
}

function usage(costCny = 0.001): ToolChatResult['usage'] {
  return { promptTokens: 10, completionTokens: 5, costCny };
}

test('自主循环：工具调用后拿到最终答复', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-loop-'));
  const exec: ExecFn = async () => ({ stdout: '', stderr: '', code: 0 });
  const tools = new ToolRuntime({ audit: new AuditLog(join(dir, 'audit.jsonl')), exec });
  const model = new FakeModel([
    {
      content: '',
      toolCalls: [{ id: 'c1', name: 'read_file', arguments: '{"path":"package.json"}' }],
      usage: usage(),
    },
    { content: '做完了', toolCalls: [], usage: usage() },
  ]);

  const result = await runAutonomy('读 package.json', {
    model,
    tools,
    system: '测试人格',
    maxSteps: 3,
    audit: new AuditLog(join(dir, 'audit.jsonl')),
  });

  assert.equal(result.text, '做完了');
  assert.equal(result.steps, 2);
  assert.equal(result.usage.promptTokens, 20);
  await rm(dir, { recursive: true, force: true });
});

test('自主循环：步数到顶会停', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-loop-'));
  const tools = new ToolRuntime({ audit: new AuditLog(join(dir, 'audit.jsonl')) });
  const response: ToolChatResult = {
    content: '',
    toolCalls: [{ id: 'c', name: 'read_file', arguments: '{"path":"package.json"}' }],
    usage: usage(),
  };
  const model = new FakeModel([response, response, response]);

  const result = await runAutonomy('循环', { model, tools, system: '', maxSteps: 2 });
  assert.ok(result.text.includes('步数到顶'));
  assert.equal(result.steps, 2);
  await rm(dir, { recursive: true, force: true });
});

test('自主循环：预算到顶会停', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-loop-'));
  const tools = new ToolRuntime({ audit: new AuditLog(join(dir, 'audit.jsonl')) });
  const model = new FakeModel([
    {
      content: '',
      toolCalls: [{ id: 'c', name: 'read_file', arguments: '{"path":"package.json"}' }],
      usage: usage(1),
    },
  ]);

  const result = await runAutonomy('花钱', { model, tools, system: '', maxSteps: 3, maxCostCny: 0.05 });
  assert.ok(result.text.includes('预算到顶'));
  await rm(dir, { recursive: true, force: true });
});

test('OpenAIToolModel 解析 tool_calls 与 usage', async () => {
  const fetchImpl = (async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: '',
              tool_calls: [
                { id: 'call_1', function: { name: 'read_file', arguments: '{"path":"package.json"}' } },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as unknown as typeof fetch;

  const model = new OpenAIToolModel({
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    apiKey: 'k',
    pricePerMillion: { input: 2, output: 8 },
    fetchImpl,
  });
  const result = await model.chat([{ role: 'user', content: 'x' }], []);
  assert.equal(result.toolCalls[0]?.name, 'read_file');
  assert.equal(result.toolCalls[0]?.arguments, '{"path":"package.json"}');
  assert.ok(Math.abs(result.usage.costCny - 0.00006) < 1e-9);
});
