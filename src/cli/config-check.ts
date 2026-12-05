import { readFile } from 'node:fs/promises';
import { buildConfig, redactConfig, validateConfig, type RawConfig } from '../config.js';

// 方便手动跑：没 export 的话从仓库根的 .env 补上（systemd 本来就是这么喂的）
try {
  const env = await readFile('.env', 'utf8');
  for (const line of env.split('\n')) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match === null) continue;
    const [, key, value] = match;
    if (key !== undefined && value !== undefined && process.env[key] === undefined) {
      process.env[key] = value.replace(/^['"]|['"]$/g, '');
    }
  }
} catch {
  // 没有 .env 就算了
}

/** 打印解析后的配置（脱敏）和校验结果；有 error 时退出码 1。 */
const path = process.argv[2] ?? process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json';

function mask(value: string | undefined): string {
  return value === undefined || value.length === 0 ? '（未设置）' : `${value.slice(0, 4)}…${value.slice(-4)}`;
}

let raw: RawConfig;
try {
  raw = JSON.parse(await readFile(path, 'utf8')) as RawConfig;
} catch (error) {
  console.error(`读不到配置 ${path}: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const config = buildConfig(raw);
const issues = validateConfig(config);
const errors = issues.filter((issue) => issue.level === 'error');
const warns = issues.filter((issue) => issue.level === 'warn');
const redacted = redactConfig(config) as Record<string, unknown>;

const lines = [
  `配置：${path}`,
  `主人：${config.ownerIds.join(', ') || '（无）'}`,
  `管理员：${config.adminIds.join(', ') || '（无）'}`,
  `NapCat：${config.transport.url}（token ${mask(config.transport.accessToken)}）`,
  `模型：${config.model.model} @ ${config.model.baseUrl}（key ${mask(config.model.apiKey)}）`,
  `识图：${config.vision.provider} @ ${config.vision.baseUrl}`,
  `语音：${config.speaker.engine} @ ${config.speaker.sherpaUrl}（enabled=${String(config.speaker.enabled)}，设备 ${config.speaker.device}）`,
  `允许的群：${config.policy.allowedGroups?.join(', ') ?? '（未限制，所有群都会回）'}`,
  `每日预算：¥${config.policy.dailyCostCny}`,
  `数据：${config.storagePath} / ${config.eventsPath}`,
  `问题：${errors.length} error / ${warns.length} warn`,
];
for (const issue of issues) {
  lines.push(`  ${issue.level === 'error' ? '✖' : '⚠'} ${issue.field}: ${issue.message}`);
}
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ ok: errors.length === 0, issues, config: redacted }, null, 2));
} else {
  console.log(lines.join('\n'));
}
process.exit(errors.length === 0 ? 0 : 1);
