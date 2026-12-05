import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface InterestProfile {
  v: 1;
  likes: string[];
  dislikes: string[];
  updatedAt: string;
}

const DEFAULTS: Omit<InterestProfile, 'updatedAt'> = {
  v: 1,
  likes: ['科技', '编程', '游戏', '音乐', '猫', '动画'],
  dislikes: [],
};

export async function loadProfile(file = 'data/interests.json'): Promise<InterestProfile> {
  try {
    const raw = await readFile(file, 'utf8');
    const doc = JSON.parse(raw) as Partial<InterestProfile>;
    return {
      v: 1,
      likes: Array.isArray(doc.likes) ? doc.likes : [...DEFAULTS.likes],
      dislikes: Array.isArray(doc.dislikes) ? doc.dislikes : [],
      updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : new Date().toISOString(),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { ...DEFAULTS, updatedAt: new Date().toISOString() };
    }
    throw error;
  }
}

export async function saveProfile(profile: InterestProfile, file = 'data/interests.json'): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(profile, null, 2), { encoding: 'utf8', mode: 0o600 });
  await chmod(tmp, 0o600).catch(() => undefined);
  await rename(tmp, file);
  await chmod(file, 0o600).catch(() => undefined);
}

export async function addInterest(
  kind: 'like' | 'dislike',
  term: string,
  file = 'data/interests.json',
): Promise<InterestProfile> {
  const profile = await loadProfile(file);
  const value = term.trim();
  if (value.length === 0) return profile;
  const list = kind === 'like' ? profile.likes : profile.dislikes;
  if (!list.some((item) => item.toLowerCase() === value.toLowerCase())) list.push(value);
  profile.updatedAt = new Date().toISOString();
  await saveProfile(profile, file);
  return profile;
}
