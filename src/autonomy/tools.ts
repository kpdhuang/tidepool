import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { BingSearch, type SearchHit, type WebSearchLike } from '../adapters/web-search.js';
import { AuditLog } from './audit.js';
import {
  checkCommand,
  checkPath,
  FETCH_ALLOWLIST,
  FETCH_MAX_REDIRECTS,
  SERVICE_ALLOWLIST,
  WORKSPACE,
} from './charter.js';

const execFileAsync = promisify(execFile);

export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number;
}

export type ExecFn = (
  file: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number },
) => Promise<ExecResult>;

const defaultExec: ExecFn = async (file, args, options) => {
  try {
    const { stdout, stderr } = await execFileAsync(file, args, {
      cwd: options.cwd,
      timeout: options.timeoutMs ?? 30_000,
      maxBuffer: 2_000_000,
    });
    return { stdout, stderr, code: 0 };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; code?: number | string; message?: string };
    return {
      stdout: err.stdout ?? '',
      stderr: err.stderr ?? err.message ?? '',
      code: typeof err.code === 'number' ? err.code : 1,
    };
  }
};

export interface ToolResult {
  ok: boolean;
  output: string;
}

export interface ToolRuntimeOptions {
  audit: AuditLog;
  exec?: ExecFn;
  fetchImpl?: typeof fetch;
  search?: WebSearchLike;
  workspace?: string;
  /** 本次运行允许的工具名；不传 = 全部。用于把联网搜索收在主人触发的任务里。 */
  allowedTools?: readonly string[];
}

/** 自维护任务可用的工具（明确不含联网搜索）。 */
export const MAINTENANCE_TOOLS = [
  'read_file',
  'write_file',
  'list_dir',
  'run',
  'service',
  'fetch',
] as const;

const MAX_READ = 20_000;
const MAX_WRITE = 100_000;
const MAX_OUTPUT = 4_000;

class ToolDenied extends Error {}

function truncate(text: string, limit = MAX_OUTPUT): string {
  return text.length > limit ? `${text.slice(0, limit)}…[truncated]` : text;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** 工具输出用的一行式结果格式。 */
function formatSearchHit(hit: SearchHit, rank: number): string {
  const lines = [`${rank}. ${hit.title}`, `   ${hit.url}`];
  if (hit.snippet.length > 0) lines.push(`   ${hit.snippet.slice(0, 200)}`);
  return lines.join('\n');
}

/** 受限工具运行时：模型只能通过这些工具接触主机。 */
export class ToolRuntime {
  private readonly exec: ExecFn;
  private readonly fetchImpl: typeof fetch;
  private readonly searchImpl: WebSearchLike;
  private readonly workspace: string;
  private readonly allowed: ReadonlySet<string>;

  constructor(private readonly options: ToolRuntimeOptions) {
    this.exec = options.exec ?? defaultExec;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.searchImpl = options.search ?? new BingSearch({ fetchImpl: this.fetchImpl });
    this.workspace = options.workspace ?? WORKSPACE;
    this.allowed = new Set(
      options.allowedTools ?? TOOL_DEFINITIONS.map((tool) => tool.function.name),
    );
  }

  /** 给模型看的工具定义：只包含本次允许的那些。 */
  definitions(): readonly (typeof TOOL_DEFINITIONS)[number][] {
    return TOOL_DEFINITIONS.filter((tool) => this.allowed.has(tool.function.name));
  }

  async call(name: string, rawArgs: unknown): Promise<ToolResult> {
    const args = asRecord(rawArgs);
    const started = Date.now();
    try {
      const output = await this.dispatch(name, args);
      await this.options.audit.append({
        actor: 'fish',
        tool: name,
        args,
        decision: 'allow',
        reason: 'ok',
        ok: true,
        durationMs: Date.now() - started,
      });
      return { ok: true, output };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.options.audit.append({
        actor: 'fish',
        tool: name,
        args,
        decision: error instanceof ToolDenied ? 'deny' : 'allow',
        reason: message,
        ok: false,
        durationMs: Date.now() - started,
      });
      return { ok: false, output: message };
    }
  }

  private async dispatch(name: string, args: Record<string, unknown>): Promise<string> {
    if (!this.allowed.has(name)) throw new ToolDenied(`工具未授权: ${name}`);
    switch (name) {
      case 'read_file':
        return this.readFile(args);
      case 'write_file':
        return this.writeFile(args);
      case 'list_dir':
        return this.listDir(args);
      case 'run':
        return this.run(args);
      case 'service':
        return this.service(args);
      case 'fetch':
        return this.fetchUrl(args);
      case 'search':
        return this.search(args);
      default:
        throw new ToolDenied(`未知工具: ${name}`);
    }
  }

  private async readFile(args: Record<string, unknown>): Promise<string> {
    const path = String(args['path'] ?? '');
    const checked = checkPath(path, 'read');
    if (!checked.ok) throw new ToolDenied(checked.reason ?? '路径不可读');
    const text = await readFile(checked.path, 'utf8');
    return truncate(text, MAX_READ);
  }

  private async writeFile(args: Record<string, unknown>): Promise<string> {
    const path = String(args['path'] ?? '');
    const content = String(args['content'] ?? '');
    if (content.length > MAX_WRITE) throw new ToolDenied(`内容超过 ${MAX_WRITE} 字符`);
    const checked = checkPath(path, 'write');
    if (!checked.ok) throw new ToolDenied(checked.reason ?? '路径不可写');
    await mkdir(dirname(checked.path), { recursive: true });
    await writeFile(checked.path, content, 'utf8');
    return `写入 ${checked.path}（${content.length} 字符）`;
  }

  private async listDir(args: Record<string, unknown>): Promise<string> {
    const path = String(args['path'] ?? this.workspace);
    const checked = checkPath(path, 'read');
    if (!checked.ok) throw new ToolDenied(checked.reason ?? '路径不可读');
    const entries = await readdir(checked.path, { withFileTypes: true });
    return entries
      .slice(0, 200)
      .map((entry) => `${entry.isDirectory() ? 'd' : '-'} ${entry.name}`)
      .join('\n');
  }

  private async run(args: Record<string, unknown>): Promise<string> {
    const argv = args['argv'];
    if (!Array.isArray(argv) || argv.some((part) => typeof part !== 'string')) {
      throw new ToolDenied('argv 必须是字符串数组');
    }
    const decision = checkCommand(argv as string[]);
    if (decision.decision !== 'allow') throw new ToolDenied(decision.reason);

    const [file, ...rest] = argv as string[];
    const result = await this.exec(file ?? '', rest, {
      cwd: this.workspace,
      timeoutMs: 30_000,
    });
    const body = [result.stdout, result.stderr].filter((part) => part.trim().length > 0).join('\n');
    return truncate(`exit=${result.code}\n${body}`);
  }

  private async service(args: Record<string, unknown>): Promise<string> {
    const name = String(args['name'] ?? '');
    const action = String(args['action'] ?? '');
    if (!SERVICE_ALLOWLIST.has(name)) throw new ToolDenied(`不允许的服务: ${name}`);
    if (action !== 'status' && action !== 'restart') throw new ToolDenied(`不允许的动作: ${action}`);

    if (name === 'tidepool') {
      const result =
        action === 'status'
          ? await this.exec('systemctl', ['is-active', 'tidepool'], { cwd: this.workspace })
          : await this.exec('sudo', ['-n', 'systemctl', 'restart', 'tidepool'], { cwd: this.workspace });
      return truncate(`${action} tidepool: exit=${result.code}\n${result.stdout}${result.stderr}`);
    }

    const result =
      action === 'status'
        ? await this.exec('sudo', ['-n', 'docker', 'ps', '--filter', 'name=napcat', '--format', '{{.Status}}'], {
            cwd: this.workspace,
          })
        : await this.exec('sudo', ['-n', 'docker', 'restart', 'napcat'], { cwd: this.workspace });
    return truncate(`${action} napcat: exit=${result.code}\n${result.stdout}${result.stderr}`);
  }

  private async fetchUrl(args: Record<string, unknown>): Promise<string> {
    const raw = String(args['url'] ?? '');
    let current: URL;
    try {
      current = new URL(raw);
    } catch {
      throw new ToolDenied('URL 非法');
    }

    for (let hop = 0; hop <= FETCH_MAX_REDIRECTS; hop += 1) {
      if (current.protocol !== 'https:' && current.protocol !== 'http:') {
        throw new ToolDenied('只允许 http(s)');
      }
      if (current.username.length > 0 || current.password.length > 0) {
        throw new ToolDenied('URL 不允许带凭据');
      }
      const host = current.hostname.toLowerCase();
      if (!FETCH_ALLOWLIST.has(host)) throw new ToolDenied(`域名不在白名单: ${host}`);

      // 手动跟随重定向：每一跳都重新校验域名，避免白名单域名跳到任意站点。
      const response = await this.fetchImpl(current.toString(), {
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      });
      const location = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || location === null) {
        const text = await response.text();
        return truncate(`status=${response.status}\n${text}`);
      }
      if (hop === FETCH_MAX_REDIRECTS) throw new ToolDenied('重定向次数过多');
      current = new URL(location, current);
    }
    throw new ToolDenied('重定向次数过多');
  }

  /** 联网搜索：只返回标题/链接/摘要，不打开结果页。 */
  private async search(args: Record<string, unknown>): Promise<string> {
    const query = String(args['query'] ?? '').trim();
    if (query.length === 0) throw new ToolDenied('查询词为空');
    const hits = await this.searchImpl.search(query);
    if (hits.length === 0) return '没有搜到结果（可能被限流，换个说法再试）';
    return hits.map((hit, index) => formatSearchHit(hit, index + 1)).join('\n');
  }
}

export const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '读取工作区内的文本文件。不能读 .env、config/tidepool.json、QQ 数据、记忆库。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: '相对工作区或绝对路径' } },
        required: ['path'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: '写入工作区内的文本文件。只能写 src/tests/docs/scripts/assets/data/stickers 等目录。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: '列出可读目录的内容。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run',
      description:
        '执行白名单命令（argv 数组，不是 shell 字符串）。可用：git status/log/diff/add/commit/checkout/restore/branch、npm test、npm run build、systemctl status/is-active/restart tidepool、journalctl -u 固定服务、df/free/ip/uptime、docker ps。',
      parameters: {
        type: 'object',
        properties: {
          argv: { type: 'array', items: { type: 'string' }, minItems: 1 },
        },
        required: ['argv'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'service',
      description: '查看或重启 tidepool / napcat。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', enum: ['tidepool', 'napcat'] },
          action: { type: 'string', enum: ['status', 'restart'] },
        },
        required: ['name', 'action'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fetch',
      description: '抓取白名单域名的网页（只读 GET）。',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string' } },
        required: ['url'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search',
      description: '联网搜索资料（Bing），返回标题、链接和摘要；结果页不在抓取白名单，只能基于摘要回答。',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: '搜索关键词或问题' } },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
] as const;
