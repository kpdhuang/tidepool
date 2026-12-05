/**
 * 无依赖 WebSocket 仿真网关：把契约帧翻译成 SimWorld 动作/遥测。
 * 用法同真实身体：TIDEPOOL_BODY=ws://127.0.0.1:8765
 */
import { createHash } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import { createServer } from 'node:http';
import type { Duplex } from 'node:stream';
import { SimWorld, type SimWorldConfig } from './world.js';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function handshakeKey(key: string): string {
  return createHash('sha1').update(`${key}${GUID}`).digest('base64');
}

function textFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  let header: Buffer;
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([header, payload]);
}

export interface SimGatewayOptions extends SimWorldConfig {
  host?: string;
  port?: number;
}

export class SimGateway {
  private server: Server | undefined;
  private timer: NodeJS.Timeout | undefined;
  readonly world: SimWorld;
  private readonly clients = new Set<Duplex>();

  constructor(private readonly options: SimGatewayOptions) {
    this.world = new SimWorld(options);
  }

  async listen(): Promise<number> {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('tidepool body sim\n');
    });
    this.server = server;
    server.on('upgrade', (request, socket) => this.onUpgrade(request, socket));

    await new Promise<void>((resolve) => server.listen(this.options.port ?? 8765, this.options.host ?? '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : (this.options.port ?? 8765);
    const period = 1_000 / this.world.limits.telemetryHz;
    this.timer = setInterval(() => this.tick(period / 1_000), period);
    this.timer.unref();
    return port;
  }

  async close(): Promise<void> {
    if (this.timer !== undefined) clearInterval(this.timer);
    for (const socket of this.clients) socket.destroy();
    this.clients.clear();
    await new Promise<void>((resolve) => {
      if (this.server === undefined) return resolve();
      this.server.close(() => resolve());
    });
  }

  private onUpgrade(request: IncomingMessage, socket: Duplex): void {
    const key = request.headers['sec-websocket-key'];
    if (typeof key !== 'string') {
      socket.destroy();
      return;
    }
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${handshakeKey(key)}`,
        '',
        '',
      ].join('\r\n'),
    );
    this.clients.add(socket);
    const hello = {
      type: 'hello',
      v: 1,
      kind: 'sim',
      id: 'sim-01',
      caps: ['move', 'look', 'speak', 'express', 'light', 'perceive'],
      limits: this.world.limits,
      sensors: ['lidar', 'imu'],
    };
    socket.write(textFrame(JSON.stringify(hello)));

    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const frame = this.readFrame(buffer);
        if (frame === null) break;
        buffer = buffer.subarray(frame.bytes);
        if (frame.opcode === 0x8) {
          socket.destroy();
          this.clients.delete(socket);
          return;
        }
        if (frame.opcode === 0x9) {
          socket.write(Buffer.from([0x8a, 0x00]));
          continue;
        }
        if (frame.opcode !== 0x1) continue;
        this.onCommand(frame.text, socket);
      }
    });
    socket.on('close', () => this.clients.delete(socket));
    socket.on('error', () => this.clients.delete(socket));
  }

  private readFrame(buffer: Buffer): { opcode: number; text: string; bytes: number } | null {
    if (buffer.length < 2) return null;
    const first = buffer[0] ?? 0;
    const second = buffer[1] ?? 0;
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let length = second & 0x7f;
    let offset = 2;
    if (length === 126) {
      if (buffer.length < 4) return null;
      length = buffer.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (buffer.length < 10) return null;
      length = Number(buffer.readBigUInt64BE(2));
      offset = 10;
    }
    const maskOffset = masked ? 4 : 0;
    if (buffer.length < offset + maskOffset + length) return null;
    const mask = masked ? buffer.subarray(offset, offset + 4) : undefined;
    offset += maskOffset;
    const payload = Buffer.from(buffer.subarray(offset, offset + length));
    if (mask !== undefined) {
      for (let i = 0; i < payload.length; i += 1) payload[i] = (payload[i] ?? 0) ^ (mask[i % 4] ?? 0);
    }
    return { opcode, text: payload.toString('utf8'), bytes: offset + length };
  }

  private onCommand(text: string, socket: Duplex): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof parsed !== 'object' || parsed === null) return;
    const record = parsed as { id?: unknown; type?: unknown; v?: unknown; w?: unknown; durationMs?: unknown };
    const id = typeof record.id === 'string' ? record.id : 'n/a';
    const type = typeof record.type === 'string' ? record.type : '';
    const result = this.world.command({
      type,
      v: Number(record.v ?? 0),
      w: Number(record.w ?? 0),
      durationMs: Number(record.durationMs ?? 0),
    });
    socket.write(textFrame(JSON.stringify({ type: 'ack', id, ok: result.ok, ...(result.why !== undefined ? { why: result.why } : {}) })));
  }

  private tick(dtSeconds: number): void {
    const events = this.world.step(dtSeconds);
    if (this.clients.size === 0) return;
    const telemetry = textFrame(JSON.stringify(this.world.telemetry()));
    const percept = textFrame(JSON.stringify(this.world.percept()));
    const eventFrames = events.map((event) => textFrame(JSON.stringify(event)));
    for (const socket of this.clients) {
      socket.write(telemetry);
      socket.write(percept);
      for (const frame of eventFrames) socket.write(frame);
    }
  }
}
