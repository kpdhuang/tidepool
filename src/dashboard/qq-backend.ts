/**
 * QQ 协议端抽象：dashboard 不直接绑 NapCat。
 * 换 NapCat / SnowLuma / LLOneBot 时只需要换这里的一个适配器。
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type QqBackendName = 'napcat' | 'snowluma';

export interface QqBackend {
  readonly name: QqBackendName;
  /** 把最新二维码同步到 data/qq-qr.png；没有码返回 false */
  syncQr(root: string): Promise<boolean>;
  /** 读当前二维码图片 */
  qr(root: string): Promise<Buffer | undefined>;
  /** 二维码文件 mtime（毫秒） */
  qrMtime(root: string): Promise<number | undefined>;
  /** 重启协议端；不支持就抛出明确错误 */
  restart(): Promise<void>;
  /** 协议端版本/镜像标签 */
  version(): Promise<string | undefined>;
}

/** NapCat：从容器里 docker cp 二维码，重启用 docker restart。 */
export class NapCatBackend implements QqBackend {
  readonly name = 'napcat' as const;
  private lastSyncAt = 0;

  constructor(
    private readonly options: {
      container?: string;
      /** 容器内二维码路径 */
      containerQrPath?: string;
    } = {},
    private readonly exec: typeof execFileAsync = execFileAsync,
  ) {}

  private target(root: string): string {
    return join(root, 'data', 'qq-qr.png');
  }

  async syncQr(root: string): Promise<boolean> {
    const now = Date.now();
    if (now - this.lastSyncAt < 4_000) return true;
    this.lastSyncAt = now;
    const target = this.target(root);
    const tmp = `${target}.tmp`;
    try {
      await mkdir(join(root, 'data'), { recursive: true });
      await this.exec('docker', [
        'cp',
        `${this.options.container ?? 'napcat'}:${this.options.containerQrPath ?? '/app/napcat/cache/qrcode.png'}`,
        tmp,
      ], { timeout: 3_000 });
      await rename(tmp, target);
      return true;
    } catch {
      return false;
    }
  }

  async qr(root: string): Promise<Buffer | undefined> {
    try {
      return await readFile(this.target(root));
    } catch {
      return undefined;
    }
  }

  async qrMtime(root: string): Promise<number | undefined> {
    try {
      return (await stat(this.target(root))).mtimeMs;
    } catch {
      return undefined;
    }
  }

  async restart(): Promise<void> {
    await this.exec('docker', ['restart', this.options.container ?? 'napcat']);
  }

  async version(): Promise<string | undefined> {
    try {
      const { stdout } = await this.exec('docker', [
        'inspect',
        '--format',
        '{{.Config.Image}}',
        this.options.container ?? 'napcat',
      ]);
      return stdout.trim() || undefined;
    } catch {
      return undefined;
    }
  }
}

/**
 * SnowLuma 预留适配器：它同样输出 OneBot v11，但二维码/重启入口不同。
 * 具体实现要等真正接入时补；现在先保证 dashboard 不会硬编码 NapCat。
 */
export class SnowLumaBackend implements QqBackend {
  readonly name = 'snowluma' as const;

  async syncQr(_root: string): Promise<boolean> {
    return false;
  }

  async qr(_root: string): Promise<Buffer | undefined> {
    return undefined;
  }

  async qrMtime(_root: string): Promise<number | undefined> {
    return undefined;
  }

  async restart(): Promise<void> {
    throw new Error('SnowLuma 适配器还没实现：需要接入它的 WebUI/登录接口');
  }

  async version(): Promise<string | undefined> {
    return undefined;
  }
}

export function createQqBackend(env: NodeJS.ProcessEnv = process.env): QqBackend {
  const name = (env.TIDEPOOL_QQ_BACKEND ?? 'napcat').toLowerCase();
  if (name === 'snowluma') return new SnowLumaBackend();
  return new NapCatBackend();
}

let defaultBackend: QqBackend | undefined;

/** dashboard 默认后端；测试/多实例可自己注入。 */
export function defaultQqBackend(): QqBackend {
  defaultBackend ??= createQqBackend();
  return defaultBackend;
}
