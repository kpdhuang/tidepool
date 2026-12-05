import type { ModelTier } from '../policy/types.js';
import type { ModelPort } from '../ports/model.js';

/** 按档位取模型；缺档时回退到默认实现。 */
export class ModelRegistry {
  constructor(
    private readonly models: Partial<Record<ModelTier, ModelPort>>,
    private readonly fallback: ModelPort,
  ) {}

  resolve(tier: ModelTier): ModelPort {
    return this.models[tier] ?? this.fallback;
  }

  get tierNames(): ModelTier[] {
    return Object.keys(this.models) as ModelTier[];
  }
}
