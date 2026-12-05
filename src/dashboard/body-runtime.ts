import { appendFile } from 'node:fs/promises';
import { createBody } from '../adapters/body-factory.js';
import { BodyGovernor, type BodyGovernorConfig } from '../app/body-governor.js';
import type { BodyAck, BodyCommand, BodyEvent, BodyHello, BodyLogEntry, BodyPose, BodyPort } from '../ports/body.js';

export interface BodyTelemetry {
  batteryPct: number;
  speed: number;
  pose: BodyPose;
  tempC?: number;
  tiltDeg?: number;
  at: number;
}

export interface BodySendResult {
  ok: boolean;
  why?: string;
  ack?: BodyAck;
  command?: BodyCommand;
}

/** 仪表盘/Agent 共用的身体运行时：握手、事件订阅、治理、审计。 */
export class BodyRuntime {
  private telemetryValue: BodyTelemetry | undefined;
  private lastPercept: { obstacles: Array<{ angle: number; distanceM: number }>; faces?: number; at: number } | undefined;
  readonly log: BodyLogEntry[] = [];
  private readonly unsubscribe: () => void;

  private constructor(
    readonly backend: string,
    readonly port: BodyPort,
    readonly hello: BodyHello,
    readonly governor: BodyGovernor,
  ) {
    this.unsubscribe = port.onEvent((event) => this.onEvent(event));
  }

  static async connect(target: string, config?: BodyGovernorConfig): Promise<BodyRuntime> {
    const port = createBody(target);
    const hello = await port.connect();
    const runtime = new BodyRuntime(target, port, hello, new BodyGovernor(config));
    runtime.push({ at: Date.now(), kind: 'event', detail: `connected ${hello.kind} (${hello.id})` });
    return runtime;
  }

  private push(entry: BodyLogEntry): void {
    this.log.push(entry);
    if (this.log.length > 60) this.log.shift();
    // 审计落盘：dashboard 重启后 !body why 还能看到最近动作
    void appendFile('data/body-events.jsonl', `${JSON.stringify(entry)}\n`).catch(() => undefined);
  }

  private onEvent(event: BodyEvent): void {
    const at = Date.now();
    if (event.type === 'telemetry') {
      const telemetry: BodyTelemetry = { ...event, at };
      this.telemetryValue = telemetry;
      return;
    }
    if (event.type === 'percept') {
      this.lastPercept = { obstacles: event.obstacles, at, ...(event.faces !== undefined ? { faces: event.faces } : {}) };
      return;
    }
    if (event.type === 'fault') {
      this.push({ at, kind: 'fault', detail: event.code + (event.detail === undefined ? '' : ` ${event.detail}`) });
      return;
    }
    this.push({ at, kind: 'event', detail: event.kind + (event.detail === undefined ? '' : ` ${event.detail}`) });
  }

  snapshot(): Record<string, unknown> {
    const telemetry = this.telemetryValue;
    return {
      ok: true,
      backend: this.backend,
      hello: this.hello,
      telemetry: telemetry ?? null,
      percept: this.lastPercept ?? null,
      lease: { active: this.governor.leaseActive(), until: null },
      governor: this.governor.stats(),
      log: this.log.slice(-30),
    };
  }

  grantTeleop(): void {
    this.governor.grantTeleop();
  }

  async send(
    command: BodyCommand,
    options: { source: 'owner' | 'agent' | 'teleop'; confirmed?: boolean } = { source: 'owner' },
  ): Promise<BodySendResult> {
    const gate = this.governor.gate(command, {
      hello: this.hello,
      source: options.source,
      ...(options.confirmed !== undefined ? { confirmed: options.confirmed } : {}),
      ...(this.telemetryValue !== undefined ? { batteryPct: this.telemetryValue.batteryPct } : {}),
    });
    if (!gate.ok) {
      this.push({ at: Date.now(), kind: 'command', detail: command.type, ok: false, why: gate.reason });
      return { ok: false, why: gate.reason };
    }
    const ack = await this.port.send(gate.command);
    this.push({
      at: Date.now(),
      kind: 'command',
      detail: `${gate.command.type}${gate.command.type === 'move' ? ` ${gate.command.v.toFixed(2)}/${gate.command.w.toFixed(2)} ${gate.command.durationMs}ms` : ''}`,
      ok: ack.ok,
      ...(ack.why !== undefined ? { why: ack.why } : {}),
    });
    return { ok: ack.ok, ...(ack.why !== undefined ? { why: ack.why } : {}), ack, command: gate.command };
  }

  async close(): Promise<void> {
    this.unsubscribe();
    await this.port.close();
  }
}
