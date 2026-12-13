#!/usr/bin/env node
// 问中转站要真实账单：/v1/usage 返回余额、今日用量和实际扣费（list cost × 账户折扣）。
// 本地 events.jsonl 只按配置单价估算，长期会和真实扣费分叉，所以以这里为准。
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = process.argv[2] ?? '.';
const config = JSON.parse(await readFile(join(root, 'config/tidepool.json'), 'utf8'));
const model = config.model ?? {};
// 账单在中转站账号上：优先用 alt（GPT 中转站），它才是持有余额的那一端。
const billing = model.alt ?? model;
const baseUrl = typeof billing.baseUrl === 'string' ? billing.baseUrl : '';
const apiKey =
  (typeof billing.apiKey === 'string' && billing.apiKey.trim()) ||
  process.env.TIDEPOOL_MODEL_KEY ||
  (typeof model.apiKey === 'string' ? model.apiKey : '') ||
  process.env.DEEPSEEK_API_KEY ||
  '';
if (baseUrl.length === 0 || apiKey.length === 0) {
  console.error('找不到中转站 baseUrl / apiKey（config.model.alt 或环境变量）');
  process.exit(1);
}
const url = `${baseUrl.replace(/\/+$/, '')}/usage`;
const response = await fetch(url, { headers: { authorization: `Bearer ${apiKey}` } });
if (!response.ok) {
  console.error(`GET ${url} -> ${response.status}`);
  process.exit(1);
}
const data = await response.json();
const today = data.usage?.today ?? {};
console.log(JSON.stringify({
  unit: data.unit,
  balance: data.balance,
  today: {
    requests: today.requests,
    actualCost: today.actual_cost,
    listCost: today.cost,
    tokens: today.total_tokens,
    input: today.input_tokens,
    output: today.output_tokens,
    cacheRead: today.cache_read_tokens,
  },
}));

// 机器人自己占多少：只统计今天、且带 token 数的 turn。
const todayKey = new Date().toISOString().slice(0, 10);
let turns = 0, input = 0, output = 0, ledgerCny = 0;
try {
  for (const line of (await readFile(join(root, 'data/events.jsonl'), 'utf8')).split('\n')) {
    if (line.trim() === '') continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type !== 'turn' || typeof event.at !== 'string' || !event.at.startsWith(todayKey)) continue;
    turns += 1;
    input += event.promptTokens ?? 0;
    output += event.completionTokens ?? 0;
    ledgerCny += event.costCny ?? 0;
  }
} catch {
  // 没有事件文件就只报供应商数字。
}
if (turns > 0 && Number(today.total_tokens) > 0) {
  // token 占比会被便宜档的缓存读取稀释，只作参考；机器人自己花了多少看本地账本。
  const share = (input + output) / Number(today.total_tokens);
  console.log(JSON.stringify({
    bot: {
      turns,
      input,
      output,
      tokenShare: Number(share.toFixed(4)),
      ledgerCny: Number(ledgerCny.toFixed(4)),
    },
  }));
}
