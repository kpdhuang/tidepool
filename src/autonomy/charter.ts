import { basename, isAbsolute, resolve } from 'node:path';

/** 她居住的工作区。 */
export const WORKSPACE = process.env.TIDEPOOL_ROOT ?? process.cwd();

/** 允许读的根目录。 */
export const READ_ROOTS = [WORKSPACE, `${process.env.HOME ?? ''}/health`] as const;

/** 允许写的根目录：只碰自己的代码、文档、脚本、素材、私有数据。 */
export const WRITE_ROOTS = [
  `${WORKSPACE}/src`,
  `${WORKSPACE}/tests`,
  `${WORKSPACE}/docs`,
  `${WORKSPACE}/scripts`,
  `${WORKSPACE}/assets`,
  `${WORKSPACE}/data/stickers`,
  `${WORKSPACE}/data/reports`,
] as const;

/** 永远不碰：密钥、QQ 数据、记忆库、依赖、.git、DSH。 */
const DENY_PATTERNS: readonly RegExp[] = [
  /(^|\/)\.env$/,
  /(^|\/)config\/tidepool\.json$/,
  /(^|\/)\.ssh(\/|$)/,
  /(^|\/)qq(\/|$)/,
  /(^|\/)data\/memory\.json$/,
  /(^|\/)data\/events\.jsonl$/,
  /(^|\/)node_modules(\/|$)/,
  /(^|\/)\.git(\/|$)/,
  /(^|\/)\.dsh(\/|$)/,
  /(^|\/)\.config(\/|$)/,
];

export type AccessMode = 'read' | 'write';

export interface PathDecision {
  ok: boolean;
  path: string;
  reason?: string;
}

function normalize(input: string, base = WORKSPACE): string {
  const absolute = isAbsolute(input) ? input : resolve(base, input);
  return resolve(absolute).replace(/\/+$/, '');
}

function within(path: string, roots: readonly string[]): string | undefined {
  return roots.find((root) => path === root || path.startsWith(`${root}/`));
}

function denied(path: string): boolean {
  return DENY_PATTERNS.some((pattern) => pattern.test(path));
}

export function checkPath(input: string, mode: AccessMode): PathDecision {
  if (typeof input !== 'string' || input.trim().length === 0) {
    return { ok: false, path: '', reason: '路径为空' };
  }
  const path = normalize(input);
  if (denied(path)) return { ok: false, path, reason: '命中隐私/系统保护名单' };
  const roots = mode === 'read' ? READ_ROOTS : WRITE_ROOTS;
  if (within(path, roots) === undefined) {
    return { ok: false, path, reason: mode === 'read' ? '不在可读目录' : '不在可写目录' };
  }
  return { ok: true, path };
}

export type Risk = 'allow' | 'confirm' | 'deny';

export interface CommandDecision {
  decision: Risk;
  reason: string;
}

const GIT_ALLOWED = new Set([
  'status',
  'log',
  'diff',
  'show',
  'add',
  'commit',
  'checkout',
  'restore',
  'branch',
  'rev-parse',
  'stash',
]);

const GIT_DENIED = new Set(['push', 'remote', 'reset', 'clean', 'config', 'filter-branch']);

const NPM_SCRIPTS = new Set(['build', 'test', 'lint']);

const SYSTEMCTL_ACTIONS = new Set(['status', 'is-active', 'restart']);
const RESTARTABLE = new Set(['tidepool']);

const JOURNAL_ALLOWED_UNITS = new Set(['tidepool', 'tidepool-health', 'dsh-web', 'dsh-tunnel', 'wifi-prefer-hotspot']);

const SIMPLE_ALLOWED = new Set(['df', 'free', 'ip', 'uptime', 'uname', 'ls']);

export const SERVICE_ALLOWLIST = new Set(['tidepool', 'napcat']);
export const FETCH_ALLOWLIST = new Set([
  'api.deepseek.com',
  'registry.npmmirror.com',
  'dashscope.aliyuncs.com',
  'open.bigmodel.cn',
  // B站：只读公开热门/排行/视频页，不下载视频、不带凭据
  'www.bilibili.com',
  'api.bilibili.com',
  'b23.tv',
]);

/** 抓取时允许跟随的重定向次数；每一跳都会重新校验域名。 */
export const FETCH_MAX_REDIRECTS = 3;

function deny(reason: string): CommandDecision {
  return { decision: 'deny', reason };
}

function allow(reason: string): CommandDecision {
  return { decision: 'allow', reason };
}

/**
 * argv 白名单。只接受 execFile 的 argv，不接受 shell 字符串。
 * 这是策略层，不是沙箱；目的是挡住误操作和常见越权。
 */
export function checkCommand(argv: readonly string[]): CommandDecision {
  if (!Array.isArray(argv) || argv.length === 0) return deny('argv 为空');
  if (argv.some((part) => typeof part !== 'string')) return deny('argv 含非字符串');
  const command = basename(argv[0] ?? '');

  if (command === 'git') {
    const sub = argv[1] ?? '';
    if (GIT_DENIED.has(sub)) return deny(`git ${sub} 被禁止`);
    if (!GIT_ALLOWED.has(sub)) return deny(`git ${sub} 不在白名单`);
    return allow(`git ${sub}`);
  }

  if (command === 'npm') {
    const sub = argv[1] ?? '';
    if (sub === 'test') return allow('npm test');
    if (sub === 'run' && NPM_SCRIPTS.has(argv[2] ?? '')) return allow(`npm run ${argv[2]}`);
    return deny(`npm ${sub || '(空)'} 被禁止（安装/发布需主人点头）`);
  }

  if (command === 'node') {
    const script = argv[1] ?? '';
    if (script.length === 0) return deny('node 必须带脚本路径');
    const checked = checkPath(script, 'read');
    if (!checked.ok) return deny(`node 脚本不可读: ${checked.reason ?? ''}`);
    return allow('node 运行工作区内脚本');
  }

  if (command === 'systemctl') {
    const action = argv[1] ?? '';
    if (!SYSTEMCTL_ACTIONS.has(action)) return deny(`systemctl ${action} 被禁止`);
    if (action === 'restart' && !RESTARTABLE.has(argv[2] ?? '')) {
      return deny(`不允许重启 ${argv[2] ?? '(空)'}`);
    }
    return allow(`systemctl ${action}`);
  }

  if (command === 'journalctl') {
    const unitIndex = argv.indexOf('-u');
    const unit = unitIndex >= 0 ? argv[unitIndex + 1] : undefined;
    if (unit === undefined || !JOURNAL_ALLOWED_UNITS.has(unit)) {
      return deny(`journalctl 只允许固定服务: ${[...JOURNAL_ALLOWED_UNITS].join(', ')}`);
    }
    if (argv.includes('--vacuum-size') || argv.includes('--vacuum-time')) {
      return deny('不允许清理 journal');
    }
    return allow(`journalctl -u ${unit}`);
  }

  if (command === 'wpa_cli') {
    if (argv[1] === 'status' || argv[1] === '-i') return allow('wpa_cli status');
    return deny('wpa_cli 只允许只读查询');
  }

  if (command === 'docker') {
    if (argv[1] === 'ps') return allow('docker ps');
    return deny('docker 只允许 ps');
  }

  if (SIMPLE_ALLOWED.has(command)) return allow(`${command} 只读命令`);

  return deny(`${command} 不在白名单`);
}
