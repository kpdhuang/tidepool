import type { ModelPort, ModelRequest, ModelResult } from '../ports/model.js';
import { readModelProvider, type ModelProvider } from './model-provider.js';

export interface SwitchableModelOptions {
  primary: ModelPort;
  alt: ModelPort;
  /** data/model-provider.json */
  statePath: string;
}

/**
 * 每次调用前读一次开关文件，切模型不用重启进程。
 * 文件很小，一轮只读一次，开销可以忽略。
 */
export class SwitchableModel implements ModelPort {
  constructor(private readonly options: SwitchableModelOptions) {}

  get name(): string {
    return `switchable(${this.options.primary.name}|${this.options.alt.name})`;
  }

  /** 最近一次实际调用的是哪个模型；面板切换后这里跟着变。 */
  get label(): string {
    return this.lastLabel ?? this.options.primary.label ?? this.options.primary.name;
  }

  private lastLabel: string | undefined;

  async complete(request: ModelRequest): Promise<ModelResult> {
    const provider: ModelProvider = await readModelProvider(this.options.statePath).catch(() => 'primary');
    const port = provider === 'alt' ? this.options.alt : this.options.primary;
    this.lastLabel = port.label ?? port.name;
    return port.complete(request);
  }
}
