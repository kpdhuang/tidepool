/** 主机侧对身体服务的轻量客户端：不关心背后是 mock、ESP32 还是 ROS 桥。 */
export interface BodyState {
  ok: boolean;
  backend?: string;
  hello?: { kind: string; id: string; limits: { maxSpeed: number; maxDurationMs: number } };
  telemetry?: { batteryPct: number; speed: number; pose: { x: number; y: number; yaw: number }; at: number } | null;
  percept?: { obstacles?: Array<{ angle: number; distanceM: number }> } | null;
  governor?: { lastHour: number; lastDay: number };
  log?: Array<{ at: number; kind: string; detail: string; ok?: boolean; why?: string }>;
  error?: string;
}

export interface BodyActionResult {
  ok: boolean;
  why?: string;
  command?: unknown;
  ack?: unknown;
  error?: string;
}

export class BodyClient {
  constructor(
    private readonly baseUrl = process.env.TIDEPOOL_BODY_URL ?? 'http://127.0.0.1:8090',
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 3_000,
  ) {}

  private async call<T>(path: string, init?: RequestInit): Promise<T | undefined> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      });
      if (!response.ok && response.status !== 503) return undefined;
      return (await response.json()) as T;
    } catch {
      return undefined;
    }
  }

  async state(): Promise<BodyState | undefined> {
    return this.call<BodyState>('/api/body/state');
  }

  async intent(text: string, source: 'owner' | 'agent' = 'owner', confirmed = true): Promise<BodyActionResult | undefined> {
    return this.call<BodyActionResult>('/api/body/intent', {
      method: 'POST',
      body: JSON.stringify({ text, source, confirmed }),
    });
  }

  async stop(): Promise<BodyActionResult | undefined> {
    return this.call<BodyActionResult>('/api/body/command', {
      method: 'POST',
      body: JSON.stringify({ type: 'stop' }),
    });
  }

  /** 给模型看的一行身体在场摘要；身体不在线就返回 undefined。 */
  async summary(): Promise<string | undefined> {
    const state = await this.state();
    if (state === undefined || !state.ok) return undefined;
    const parts: string[] = [state.backend ?? '身体'];
    const telemetry = state.telemetry;
    if (telemetry !== undefined && telemetry !== null) {
      parts.push(`电量 ${Math.round(telemetry.batteryPct)}%`);
      parts.push(`位置 (${telemetry.pose.x.toFixed(1)}, ${telemetry.pose.y.toFixed(1)})`);
      const obstacle = state.percept?.obstacles?.[0];
      if (obstacle !== undefined) parts.push(`前方 ${obstacle.distanceM}m`);
    }
    const recent = state.log?.slice(-2).map((entry) => entry.detail).join('；');
    if (recent !== undefined && recent.length > 0) parts.push(`最近 ${recent}`);
    return parts.join('，');
  }
}
