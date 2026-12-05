import { appendFile, chmod, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ProposalStore } from '../../proposals/store.js';
import type { OpsContext, OpsResult } from './context.js';

function store(ctx: OpsContext): ProposalStore {
  return new ProposalStore(ctx.deps.proposalsPath ?? 'data/proposals.jsonl');
}

export async function proposals(ctx: OpsContext): Promise<OpsResult> {
  const pending = (await store(ctx).list()).filter((proposal) => proposal.status === 'pending');
  if (pending.length === 0) return { ok: true, text: '没有待审批的提案。' };
  const lines = pending.map(
    (proposal) => `- ${proposal.id}「${proposal.title}」${proposal.benefit}`,
  );
  return { ok: true, text: `待审批提案：\n${lines.join('\n')}` };
}

export async function decideProposal(
  ctx: OpsContext,
  id: string | undefined,
  status: 'approved' | 'rejected',
): Promise<OpsResult> {
  if (id === undefined || id.length === 0) {
    return { ok: false, text: `用法：!${status === 'approved' ? 'yes' : 'no'} <提案 id>` };
  }
  const proposal = await store(ctx).find(id);
  if (proposal === undefined) return { ok: false, text: `没有找到提案 ${id}` };
  if (proposal.status !== 'pending') {
    return { ok: true, text: `提案 ${id} 已经是 ${proposal.status}。` };
  }
  await store(ctx).setStatus(id, status);
  if (status === 'rejected') {
    return { ok: true, text: `好，那先不弄「${proposal.title}」。` };
  }
  const inbox = ctx.deps.inboxPath ?? 'data/dev-inbox.jsonl';
  await mkdir(dirname(inbox), { recursive: true });
  const task = {
    id: `dev_${Date.now()}`,
    at: new Date().toISOString(),
    text: `主人批准了提案 ${id}「${proposal.title}」。请评估并实现：${proposal.benefit}。先读 docs/plans/autonomy.md，改动前跑测试，先给方案。`,
    status: 'pending',
  };
  await appendFile(inbox, `${JSON.stringify(task)}\n`, 'utf8');
  await chmod(inbox, 0o600).catch(() => undefined);
  return { ok: true, text: `行，我让他去弄「${proposal.title}」。` };
}

export async function denied(ctx: OpsContext): Promise<OpsResult> {
  const path = ctx.deps.auditPath ?? 'data/audit.jsonl';
  let raw = '';
  try {
    raw = await readFile(path, 'utf8');
  } catch {
    return { ok: true, text: '还没有审计记录。' };
  }
  const entries = raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .slice(-300)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as { at?: string; tool?: string; decision?: string; reason?: string }];
      } catch {
        return [];
      }
    })
    .filter((entry) => entry.decision === 'deny')
    .slice(-10);
  if (entries.length === 0) return { ok: true, text: '最近没有被拒绝的操作。' };
  const lines = entries.map(
    (entry) => `- ${String(entry.at ?? '').slice(11, 19)} ${entry.tool ?? '?'}: ${entry.reason ?? ''}`,
  );
  return { ok: true, text: `最近被拒的操作：\n${lines.join('\n')}` };
}
