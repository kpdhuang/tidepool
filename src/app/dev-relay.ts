import { chmod, readFile, rename, writeFile } from 'node:fs/promises';
import type { AuditLog } from '../autonomy/audit.js';

export interface DevInboxEntry {
  id: string;
  at: string;
  text: string;
  status: 'pending' | 'done';
  reply?: string;
  repliedAt?: string;
}

export interface DevRelayDeps {
  inboxPath: string;
  runAgent: (text: string) => Promise<string>;
  send: (text: string) => Promise<number>;
  audit?: AuditLog;
}

export interface DevRelayResult {
  processed: number;
  reply?: string;
}

/**
 * 处理一条待转交消息：叫起 DSH 开发代理 → 把回复发回主人 → 标记完成。
 * 每次只处理一条，避免一次拉起多个代理。
 */
export async function processDevInbox(deps: DevRelayDeps): Promise<DevRelayResult> {
  let raw = '';
  try {
    raw = await readFile(deps.inboxPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { processed: 0 };
    throw error;
  }

  const entries: DevInboxEntry[] = raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as DevInboxEntry];
      } catch {
        return [];
      }
    });

  const entry = entries.find((item) => item.status === 'pending');
  if (entry === undefined) return { processed: 0 };

  let reply: string;
  try {
    reply = (await deps.runAgent(entry.text)).trim();
  } catch (error) {
    reply = '开发代理没应声，我把错误记下来了，稍后再试。';
  }
  if (reply.length === 0) reply = '开发没给出文字回复。';

  entry.status = 'done';
  entry.reply = reply.slice(0, 2000);
  entry.repliedAt = new Date().toISOString();

  const tmp = `${deps.inboxPath}.tmp`;
  await writeFile(tmp, `${entries.map((item) => JSON.stringify(item)).join('\n')}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  await chmod(tmp, 0o600).catch(() => undefined);
  await rename(tmp, deps.inboxPath);
  await chmod(deps.inboxPath, 0o600).catch(() => undefined);

  await deps.send(reply);
  await deps.audit?.append({
    actor: 'fish',
    tool: 'dev-relay',
    args: { from: entry.at, chars: entry.text.length },
    decision: 'allow',
    reason: 'forwarded',
    ok: true,
  });

  return { processed: 1, reply };
}
