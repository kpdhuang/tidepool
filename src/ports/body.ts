/** 身体契约：主机与任何躯体（ESP32 / 网关 / ROS 桥 / 模拟体）之间的唯一接口。 */

export type BodyCapability = 'move' | 'look' | 'speak' | 'express' | 'light' | 'perceive';

export interface BodyLimits {
  maxSpeed: number;
  maxTurn: number;
  maxDurationMs: number;
  telemetryHz: number;
}

/** 身体连上后发的第一条消息。 */
export interface BodyHello {
  v: 1;
  kind: string;
  id: string;
  caps: BodyCapability[];
  limits: BodyLimits;
  sensors: string[];
}

export interface BodyAck {
  id: string;
  ok: boolean;
  why?: string;
}

interface BodyCommandBase {
  /** 为什么发这条命令：审计与 `!body why` 用 */
  reason?: string;
}

export type BodyCommand = BodyCommandBase &
  (
    | { type: 'stop' }
    | { type: 'move'; v: number; w: number; durationMs: number }
    | { type: 'look'; yaw?: number; pitch?: number; durationMs?: number }
    | { type: 'speak'; text: string }
    | { type: 'express'; name: string }
    | { type: 'light'; color?: string; on?: boolean }
  );

export interface BodyPose {
  x: number;
  y: number;
  yaw: number;
}

export type BodyEvent =
  | {
      type: 'telemetry';
      batteryPct: number;
      speed: number;
      pose: BodyPose;
      tempC?: number;
      tiltDeg?: number;
    }
  | { type: 'event'; kind: 'bump' | 'pickup' | 'fall' | 'button' | 'wake'; detail?: string }
  | { type: 'percept'; obstacles: Array<{ angle: number; distanceM: number }>; faces?: number }
  | { type: 'fault'; code: string; detail?: string };

export interface BodyLogEntry {
  at: number;
  kind: 'command' | 'event' | 'fault' | 'percept';
  detail: string;
  ok?: boolean;
  why?: string;
}

export interface BodyPort {
  readonly hello: BodyHello | undefined;
  connect(): Promise<BodyHello>;
  send(command: BodyCommand): Promise<BodyAck>;
  onEvent(handler: (event: BodyEvent) => void): () => void;
  close(): Promise<void>;
}
