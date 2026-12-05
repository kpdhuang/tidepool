import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { AuditLog } from '../autonomy/audit.js';
import { bootstrap } from '../app/bootstrap.js';
import { loadConfig } from '../config.js';
import { loadPersonaFromDir } from '../persona/file-source.js';
import { personaText } from '../autonomy/runtime.js';
import { ProposalStore } from '../proposals/store.js';
import { shouldScan } from '../proposals/gate.js';
import { probeQq, sendPrivate } from './qq-send.js';

interface Candidate {
  name: string;
  url: string;
  stars: number;
  description: string;
}

interface Idea {
  title?: string;
  url?: string;
  benefit?: string;
  pitch?: string;
}

const DAY_MS = 86_400_000;
const LAST_FILE = 'data/github-scan.last';

async function searchRepos(query: string): Promise<Candidate[]> {
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=5`;
  const response = await fetch(url, {
    headers: {
      'user-agent': 'tidepool-self-update',
      accept: 'application/vnd.github+json',
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return [];
  const data = (await response.json()) as {
    items?: Array<{
      full_name?: string;
      html_url?: string;
      stargazers_count?: number;
      description?: string;
      pushed_at?: string;
    }>;
  };
  const cutoff = Date.now() - 365 * DAY_MS;
  return (data.items ?? [])
    .filter((item) => (item.stargazers_count ?? 0) >= 100)
    .filter((item) => item.pushed_at === undefined || Date.parse(item.pushed_at) >= cutoff)
    .map((item) => ({
      name: item.full_name ?? 'unknown',
      url: item.html_url ?? '',
      stars: item.stargazers_count ?? 0,
      description: (item.description ?? '').slice(0, 160),
    }))
    .filter((item) => item.url.length > 0);
}

function extractJson(text: string): Idea | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Idea;
  } catch {
    return undefined;
  }
}

const force = process.env.GITHUB_SCAN_FORCE === '1';
const dryRun = process.env.GITHUB_SCAN_DRY === '1';

let last: string | undefined;
try {
  last = (await readFile(LAST_FILE, 'utf8')).trim();
} catch {
  last = undefined;
}

const now = new Date();
if (!force && !shouldScan(last, now)) {
  console.log('未到 14 天，跳过 GitHub 扫描');
  process.exit(0);
}

const queries = ['qq bot onebot', 'ai agent memory', 'meme sticker bot'];
const candidates = new Map<string, Candidate>();
for (const query of queries) {
  for (const item of await searchRepos(query)) candidates.set(item.url, item);
}
const list = [...candidates.values()].slice(0, 12);

if (list.length === 0) {
  await mkdir('data', { recursive: true });
  await writeFile(LAST_FILE, now.toISOString(), { encoding: 'utf8', mode: 0o600 });
  console.log('没有扫到合适候选');
  process.exit(0);
}

const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');
const persona = config.personaDir ? await loadPersonaFromDir(config.personaDir) : undefined;
const { model } = await bootstrap(config);

const prompt = [
  '你在为 Tidepool 找可借鉴的 GitHub 项目。Tidepool 是跑在旧 Linux 小主机上的 QQ AI 助手，已有记忆、人格、OCR 识图、表情包、白名单工具自主循环、systemd 自维护。',
  '候选：',
  ...list.map((item) => `- ${item.name} (★${item.stars}) ${item.url}\n  ${item.description}`),
  '',
  '选 1 个最值得借鉴/集成的，输出严格 JSON：',
  '{"title":"短标题","url":"项目地址","benefit":"一句话优点","pitch":"用这个群友口吻对主人说的 2-3 句短句，先说优点，再说你想怎么做，不要 AI 腔，不要带 !yes"}',
].join('\n');

if (!(await probeQq(config.transport))) {
  console.log('QQ 桥不在线，跳过本次扫描（不花模型钱）');
  process.exit(0);
}

const result = await model.complete({
  messages: [
    { role: 'system', content: `${personaText(persona)}\n你同时是技术参谋，负责挑选值得借鉴的项目。` },
    { role: 'user', content: prompt },
  ],
  budgetTokens: 350,
  capability: 'L2',
});

const idea = extractJson(result.text);
if (idea === undefined || idea.title === undefined || idea.pitch === undefined) {
  console.log('模型没有给出可用提案');
  process.exit(0);
}

const id = `p_${Date.now()}`;
const proposal = {
  id,
  at: now.toISOString(),
  title: idea.title.slice(0, 80),
  url: idea.url ?? '',
  benefit: (idea.benefit ?? '').slice(0, 200),
  pitch: idea.pitch.slice(0, 400),
  source: 'github' as const,
  status: 'pending' as const,
};

if (dryRun) {
  console.log(JSON.stringify({ proposal, cost: result.usage.costCny }, null, 2));
  process.exit(0);
}

await new ProposalStore('data/proposals.jsonl').append(proposal);
await mkdir('data', { recursive: true });
await writeFile(LAST_FILE, now.toISOString(), { encoding: 'utf8', mode: 0o600 });
await new AuditLog('data/audit.jsonl').append({
  actor: 'fish',
  tool: 'github-scan',
  args: { query: queries, candidates: list.length },
  decision: 'allow',
  reason: 'proposal-created',
  ok: true,
});

const owner = config.ownerIds[0];
if (owner !== undefined) {
  const message = `${idea.pitch}\n\n回 !yes ${id} 或 !no ${id}`;
  const code = await sendPrivate(config.transport, owner, message);
  console.error(`qq retcode=${code}`);
}
console.log(`提案 ${id}: ${proposal.title}`);
