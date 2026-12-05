import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export type ProposalStatus = 'pending' | 'approved' | 'rejected';

export interface Proposal {
  id: string;
  at: string;
  title: string;
  url?: string;
  benefit: string;
  pitch?: string;
  source: 'github' | 'manual';
  status: ProposalStatus;
  decidedAt?: string;
}

/** 提案库：JSONL 追加，状态更新时原子重写。 */
export class ProposalStore {
  constructor(private readonly file = 'data/proposals.jsonl') {}

  async list(): Promise<Proposal[]> {
    try {
      const raw = await readFile(this.file, 'utf8');
      return raw
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .flatMap((line) => {
          try {
            return [JSON.parse(line) as Proposal];
          } catch {
            return [];
          }
        });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  async append(proposal: Proposal): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const existing = await this.list();
    const next = existing.filter((item) => item.id !== proposal.id);
    next.push(proposal);
    await this.save(next);
  }

  async find(id: string): Promise<Proposal | undefined> {
    return (await this.list()).find((proposal) => proposal.id === id);
  }

  async setStatus(id: string, status: ProposalStatus): Promise<Proposal | undefined> {
    const proposals = await this.list();
    const target = proposals.find((proposal) => proposal.id === id);
    if (target === undefined) return undefined;
    target.status = status;
    target.decidedAt = new Date().toISOString();
    await this.save(proposals);
    return target;
  }

  private async save(proposals: Proposal[]): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, `${proposals.map((proposal) => JSON.stringify(proposal)).join('\n')}\n`, 'utf8');
    await rename(tmp, this.file);
    await chmod(this.file, 0o600).catch(() => undefined);
  }
}
