import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * 需求档位：用户只表达"要多认真"，具体用哪个模型由路由器决定。
 * 这里是唯一对外的控制面，模型名不出现在输入里。
 */
export type NeedLevel = 'cheap' | 'standard' | 'best';

export const NEED_LEVELS: readonly NeedLevel[] = ['cheap', 'standard', 'best'];

export const DEFAULT_NEED_LEVEL: NeedLevel = 'standard';

export interface NeedLevelDoc {
  v: 1;
  level: NeedLevel;
  at: string;
}

export function parseNeedLevel(value: unknown): NeedLevel | undefined {
  return value === 'cheap' || value === 'standard' || value === 'best' ? value : undefined;
}

/** 自然语言控制：只说"要多认真"，不指定模型。 */
export interface NeedCommand {
  level: NeedLevel;
  label: string;
}

const NEED_COMMANDS: readonly { level: NeedLevel; label: string; pattern: RegExp }[] = [
  { level: 'cheap', label: '省钱', pattern: /^\s*省钱模式\s*$/u },
  { level: 'standard', label: '标准', pattern: /^\s*标准模式\s*$/u },
  { level: 'best', label: '认真', pattern: /^\s*认真模式\s*$/u },
];

export function parseNeedCommand(text: string): NeedCommand | undefined {
  const normalized = text.trim();
  const hit = NEED_COMMANDS.find((command) => command.pattern.test(normalized));
  return hit === undefined ? undefined : { level: hit.level, label: hit.label };
}

export async function readNeedLevel(file: string): Promise<NeedLevel> {
  try {
    const doc = JSON.parse(await readFile(file, 'utf8')) as { level?: unknown };
    return parseNeedLevel(doc.level) ?? DEFAULT_NEED_LEVEL;
  } catch {
    return DEFAULT_NEED_LEVEL;
  }
}

export async function writeNeedLevel(file: string, level: NeedLevel): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const doc: NeedLevelDoc = { v: 1, level, at: new Date().toISOString() };
  await writeFile(tmp, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
}

/**
 * 内存里的当前档位 + 定期从文件刷新（面板改完不用重启进程）。
 * 读文件失败时保持上一次的值，绝不把"认真"悄悄降成"省钱"。
 */
export class NeedLevelStore {
  private level: NeedLevel = DEFAULT_NEED_LEVEL;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly file: string,
    /** 面板写入后最多这么久生效 */
    private readonly pollMs = 3_000,
  ) {}

  async load(): Promise<NeedLevel> {
    this.level = await readNeedLevel(this.file);
    return this.level;
  }

  current(): NeedLevel {
    return this.level;
  }

  async set(level: NeedLevel): Promise<void> {
    await writeNeedLevel(this.file, level);
    this.level = level;
  }

  startPolling(): void {
    if (this.timer !== undefined) return;
    this.timer = setInterval(() => {
      void readNeedLevel(this.file).then((level) => {
        this.level = level;
      });
    }, this.pollMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }
}
