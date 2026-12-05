import { AuditLog } from '../autonomy/audit.js';
import { runAutonomy } from '../autonomy/loop.js';
import { OpenAIToolModel } from '../autonomy/model.js';
import { ToolRuntime } from '../autonomy/tools.js';
import { loadConfig } from '../config.js';
import { loadPersonaFromDir } from '../persona/file-source.js';

const task = process.argv.slice(2).join(' ').trim();
if (task.length === 0) {
  console.error('用法: node dist/src/cli/autonomy.js "任务"');
  process.exit(1);
}

const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');
const persona = config.personaDir ? await loadPersonaFromDir(config.personaDir) : undefined;
const personaText = persona
  ? [persona.name, ...persona.invariants, persona.modes.assistant].join('\n')
  : '你是这个群友，这台机器的主人。';

const model = new OpenAIToolModel({
  baseUrl: config.model.baseUrl,
  model: config.model.model,
  apiKey: config.model.apiKey,
  pricePerMillion: config.model.pricePerMillion,
});

const tools = new ToolRuntime({ audit: new AuditLog(`${process.cwd()}/data/audit.jsonl`) });

const result = await runAutonomy(task, {
  model,
  tools,
  system: personaText,
  maxSteps: 8,
  maxCostCny: 0.05,
  audit: new AuditLog(`${process.cwd()}/data/audit.jsonl`),
});

console.log(result.text);
console.error(
  `steps=${result.steps} tokens=${result.usage.promptTokens}+${result.usage.completionTokens} cost=¥${result.usage.costCny.toFixed(6)}`,
);
