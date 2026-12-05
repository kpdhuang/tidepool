import { readFileSync, readdirSync, statfsSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';

export type Tier = 'S' | 'A' | 'B' | 'C';

export interface MachineProfile {
  tier: Tier;
  cpuCores: number;
  memTotalGiB: number;
  diskFreeGiB: number;
  hasDiscreteGpu: boolean;
  gpuVendors: string[];
  assumptions: {
    averageWatts: number;
    cnyPerKwh: number;
    apiBudgetCnyPerYear: number;
  };
  estimate: {
    kwhPerYear: number;
    powerCostCnyPerYear: number;
    totalCostCnyPerYear: number;
  };
}

function detectGpuVendors(): string[] {
  const vendors = new Set<string>();
  try {
    for (const entry of readdirSync('/sys/class/drm')) {
      if (!entry.startsWith('card')) continue;
      try {
        vendors.add(readFileSync(`/sys/class/drm/${entry}/device/vendor`, 'utf8').trim());
      } catch {
        // 某些 card 条目没有 vendor 文件
      }
    }
  } catch {
    // 没有 DRM 子系统
  }
  return [...vendors];
}

/**
 * 阈值按「可用内存」判定：8G 标称的小主机会被核显 UMA 占掉约 2G，
 * 实测可用只有 ~5.7G，按标称判断会误降档。
 */
export function classify(memGiB: number, hasDiscreteGpu: boolean): Tier {
  if (memGiB >= 7 && hasDiscreteGpu) return 'S';
  if (memGiB >= 5.5) return 'A';
  if (memGiB >= 3.5) return 'B';
  return 'C';
}

export function collectProfile(options: { cnyPerKwh?: number } = {}): MachineProfile {
  const memTotalGiB = Number((totalmem() / 1024 ** 3).toFixed(1));
  const gpuVendors = detectGpuVendors();
  const hasDiscreteGpu = gpuVendors.includes('0x10de');
  const tier = classify(memTotalGiB, hasDiscreteGpu);

  let diskFreeGiB = 0;
  try {
    const stats = statfsSync('/');
    diskFreeGiB = Number(((stats.bavail * stats.bsize) / 1024 ** 3).toFixed(1));
  } catch {
    diskFreeGiB = 0;
  }

  const wattsByTier: Record<Tier, number> = { S: 20, A: 12, B: 10, C: 8 };
  const apiByTier: Record<Tier, number> = { S: 240, A: 120, B: 60, C: 30 };
  const averageWatts = wattsByTier[tier];
  const cnyPerKwh = options.cnyPerKwh ?? 0.65;
  const kwhPerYear = (averageWatts * 24 * 365) / 1000;
  const powerCostCnyPerYear = kwhPerYear * cnyPerKwh;
  const apiBudgetCnyPerYear = apiByTier[tier];

  return {
    tier,
    cpuCores: cpus().length,
    memTotalGiB,
    diskFreeGiB,
    hasDiscreteGpu,
    gpuVendors,
    assumptions: { averageWatts, cnyPerKwh, apiBudgetCnyPerYear },
    estimate: {
      kwhPerYear: Number(kwhPerYear.toFixed(1)),
      powerCostCnyPerYear: Number(powerCostCnyPerYear.toFixed(0)),
      totalCostCnyPerYear: Number((powerCostCnyPerYear + apiBudgetCnyPerYear).toFixed(0)),
    },
  };
}

export function formatProfile(profile: MachineProfile): string {
  return [
    `档位 ${profile.tier}：${profile.cpuCores} 核 / ${profile.memTotalGiB} GiB 内存 / 剩余 ${profile.diskFreeGiB} GiB 磁盘`,
    `按 ${profile.assumptions.averageWatts}W 估算，年耗电 ${profile.estimate.kwhPerYear} 度，电费约 ${profile.estimate.powerCostCnyPerYear} 元`,
    `加上 API 预算，年成本约 ${profile.estimate.totalCostCnyPerYear} 元`,
  ].join('\n');
}
