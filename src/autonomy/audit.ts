import { appendFile, chmod, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export type AuditActor = 'fish' | 'owner' | 'system';

export interface AuditEntry {
  v: 1;
  at: string;
  actor: AuditActor;
  tool: string;
  args: unknown;
  decision: 'allow' | 'deny' | 'confirm';
  reason: string;
  ok?: boolean;
  durationMs?: number;
}

const SENSITIVE = /token|key|password|secret|authorization/i;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[deep]';
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redact(item, depth + 1));
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE.test(key) && typeof item === 'string' ? '[redacted]' : redact(item, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 2000) return `${value.slice(0, 2000)}…[truncated]`;
  return value;
}

/** 每次工具调用都落一行 JSONL；密钥字段自动脱敏。 */
export class AuditLog {
  constructor(private readonly file = 'data/audit.jsonl') {}

  async append(entry: Omit<AuditEntry, 'v' | 'at'> & { at?: string }): Promise<void> {
    const record: AuditEntry = {
      v: 1,
      at: entry.at ?? new Date().toISOString(),
      ...entry,
      args: redact(entry.args),
    };
    await mkdir(dirname(this.file), { recursive: true });
    await appendFile(this.file, `${JSON.stringify(record)}\n`, 'utf8');
    await chmod(this.file, 0o600).catch(() => undefined);
  }
}
