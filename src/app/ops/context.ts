import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { WebSearchPort } from '../../ports/web-search.js';
import type { BilibiliBridge } from '../../adapters/bilibili/bridge.js';
import type { SpeakerService } from '../../adapters/speaker/piper.js';
import type { ClockPort } from '../../ports/clock.js';
import type { StoragePort } from '../../ports/storage.js';
import type { ImageRef } from '../../core/types.js';
import type { StickerPipeline } from '../../stickers/pipeline.js';
import type { AgentEvent } from '../event-store.js';
import type { Glossary } from '../glossary.js';

const execFileAsync = promisify(execFile);

export type ExecFn = (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;

export interface OpsResult {
  ok: boolean;
  text: string;
  /** 需要随文字一起发的图（比如 !meme 的表情包） */
  images?: ImageRef[];
}

export interface OpsDeps {
  exec?: ExecFn;
  storage?: StoragePort;
  eventsPath?: string;
  dailyCostCny?: number;
  clock?: ClockPort;
  /** 她→DSH 开发的信箱 */
  inboxPath?: string;
  /** 审计日志路径 */
  auditPath?: string;
  /** 提案库路径 */
  proposalsPath?: string;
  /** 兴趣档案路径 */
  interestsPath?: string;
  /** 提醒库路径 */
  remindersPath?: string;
  /** BiliBridge 搜索 */
  bilibiliBridge?: BilibiliBridge;
  /** 本地音箱 */
  speaker?: SpeakerService;
  /** 联网搜索实现；测试可注入 */
  search?: WebSearchPort;
  /** 表情包库：!memes / !meme */
  stickers?: StickerPipeline;
  /** 把图存成小屋立绘：!换图 */
  saveAsset?: (data: Buffer, mime: string) => Promise<boolean>;
  /** 群黑话小词典：!黑话 */
  glossary?: Glossary;
  /** 意图队列路径（!intents 用） */
  intentsPath?: string;
  /** 沉默后结果（!why 用） */
  silenceOutcomesPath?: string;
  /** 主动性配置（!drive 展示用） */
  initiative?: {
    enabled: boolean;
    dailyMax: number;
    minGapMinutes: number;
    silenceHours: number;
    budgetSharePercent: number;
  };
  /** 网络诊断用的网卡名与外网探针 */
  netIface?: string;
  netProbeUrl?: string;
}

export const OPS_SERVICES = [
  'dsh-web',
  'dsh-tunnel',
  'tidepool',
  'wifi-prefer-hotspot',
] as const;

export type OpsService = (typeof OPS_SERVICES)[number];

export const defaultExec: ExecFn = async (file, args) => {
  const { stdout, stderr } = await execFileAsync(file, args, { timeout: 10_000 });
  return { stdout, stderr };
};

/** 每条指令拿到的是同一份上下文：依赖 + 三个共用小工具。 */
export interface OpsContext {
  deps: OpsDeps;
  exec: ExecFn;
  /** 搜索实现；没注入时 !search 会明确报错，而不是偷偷 new 一个 */
  searchImpl?: WebSearchPort;
  run(file: string, args: string[]): Promise<string>;
  readEvents(path: string): Promise<AgentEvent[]>;
  isAllowed(service: string | undefined): service is OpsService;
}

export function createContext(deps: OpsDeps, exec: ExecFn, searchImpl?: WebSearchPort): OpsContext {
  return {
    deps,
    exec,
    searchImpl,
    async run(file, args) {
      try {
        const { stdout } = await exec(file, args);
        return stdout.trim();
      } catch (error) {
        const err = error as { stdout?: string; stderr?: string; message?: string };
        return (err.stdout ?? err.stderr ?? err.message ?? '执行失败').trim();
      }
    },
    async readEvents(path) {
      try {
        const raw = await readFile(path, 'utf8');
        return raw
          .split('\n')
          .filter((line) => line.trim().length > 0)
          .map((line) => JSON.parse(line) as AgentEvent);
      } catch {
        return [];
      }
    },
    isAllowed(service): service is OpsService {
      return service !== undefined && (OPS_SERVICES as readonly string[]).includes(service);
    },
  };
}
