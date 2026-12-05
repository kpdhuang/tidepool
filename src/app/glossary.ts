import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface GlossaryTerm {
  term: string;
  meaning: string;
  updatedAt?: string;
}

/**
 * 群黑话小词典：主人可以教（!黑话 词 = 意思），接话时只把命中的几条塞进上下文。
 * 词条很少，整份放内存即可。
 */
export class Glossary {
  private terms: GlossaryTerm[] = [];

  constructor(private readonly file = 'data/glossary.json') {}

  async load(): Promise<void> {
    try {
      const doc = JSON.parse(await readFile(this.file, 'utf8')) as unknown;
      if (!Array.isArray(doc)) return;
      this.terms = doc
        .filter((item): item is GlossaryTerm =>
          typeof item === 'object' && item !== null &&
          typeof (item as GlossaryTerm).term === 'string' &&
          typeof (item as GlossaryTerm).meaning === 'string' &&
          (item as GlossaryTerm).term.trim().length > 0)
        .map((item) => ({
          term: item.term.trim(),
          meaning: item.meaning.trim(),
          updatedAt: item.updatedAt,
        }));
    } catch {
      this.terms = [];
    }
  }

  list(): readonly GlossaryTerm[] {
    return this.terms;
  }

  async add(term: string, meaning: string): Promise<GlossaryTerm> {
    const cleanTerm = term.trim().slice(0, 40);
    const cleanMeaning = meaning.trim().slice(0, 200);
    const existing = this.terms.find((item) => item.term.toLowerCase() === cleanTerm.toLowerCase());
    const now = new Date().toISOString();
    if (existing !== undefined) {
      existing.meaning = cleanMeaning;
      existing.updatedAt = now;
    } else {
      this.terms.push({ term: cleanTerm, meaning: cleanMeaning, updatedAt: now });
    }
    await this.save();
    return { term: cleanTerm, meaning: cleanMeaning, updatedAt: now };
  }

  /** 在最近聊天里找命中的黑话，长词优先。 */
  lookup(text: string, limit = 5): GlossaryTerm[] {
    const haystack = text.toLowerCase();
    return this.terms
      .filter((item) => item.meaning.length > 0 && haystack.includes(item.term.toLowerCase()))
      .sort((a, b) => b.term.length - a.term.length)
      .slice(0, limit);
  }

  private async save(): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.terms, null, 2), { encoding: 'utf8', mode: 0o600 });
    await rename(tmp, this.file);
  }
}
