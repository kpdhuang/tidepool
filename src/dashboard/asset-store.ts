import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** 自定义角色图：存在 assets/companion/custom.<ext>，元数据在 upload.json。 */

export interface AssetMeta {
  file: string;
  updatedAt: string;
}

const DIR = 'assets/companion';
const META = 'upload.json';
const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
const ALLOWED = new Set([...Object.values(MIME_EXT), 'jpg']);

function metaPath(root: string): string {
  return join(root, DIR, META);
}

export async function loadAsset(root: string): Promise<AssetMeta | null> {
  try {
    const doc = JSON.parse(await readFile(metaPath(root), 'utf8')) as Partial<AssetMeta>;
    if (typeof doc.file !== 'string' || !ALLOWED.has(doc.file.split('.').pop() ?? '')) return null;
    return { file: doc.file, updatedAt: doc.updatedAt ?? new Date(0).toISOString() };
  } catch {
    return null;
  }
}

export function assetUrl(meta: AssetMeta): string {
  const version = Date.parse(meta.updatedAt) || 0;
  return `/assets/${meta.file}?v=${version}`;
}

/** 用 ffmpeg 归一化：长边不超过 1600，转 WebP；GIF 保留动画原样。失败则原样保存。 */
async function normalizeImage(buffer: Buffer, mime: string): Promise<{ buffer: Buffer; mime: string }> {
  if (mime === 'image/gif') return { buffer, mime };
  let dir: string | undefined;
  try {
    dir = await mkdtemp(join(tmpdir(), 'tidepool-img-'));
    const input = join(dir, 'in');
    const output = join(dir, 'out.webp');
    await writeFile(input, buffer);
    await execFileAsync(
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-frames:v', '1',
        '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-quality', '85', output],
      { timeout: 15_000 },
    );
    const normalized = await readFile(output);
    if (normalized.length === 0) throw new Error('empty');
    return { buffer: normalized, mime: 'image/webp' };
  } catch {
    return { buffer, mime };
  } finally {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function saveOwnedImage(
  root: string,
  buffer: Buffer,
  mime: string,
): Promise<AssetMeta | null> {
  const normalized = await normalizeImage(buffer, mime);
  buffer = normalized.buffer;
  mime = normalized.mime;

  const ext = MIME_EXT[mime];
  if (ext === undefined || buffer.length === 0 || buffer.length > 8 * 1024 * 1024) return null;

  const dir = join(root, DIR);
  await mkdir(dir, { recursive: true });
  const previous = await loadAsset(root);
  const file = `custom.${ext}`;
  const tmp = join(dir, `${file}.tmp`);
  await writeFile(tmp, buffer, { mode: 0o600 });
  await rename(tmp, join(dir, file));
  if (previous !== null && previous.file !== file) {
    await unlink(join(dir, previous.file)).catch(() => undefined);
  }
  const meta: AssetMeta = { file, updatedAt: new Date().toISOString() };
  await writeFile(metaPath(root), JSON.stringify(meta), { encoding: 'utf8', mode: 0o600 });
  return meta;
}

export async function readOwnedImage(root: string, name: string): Promise<Buffer | null> {
  const safe = name.match(/^custom\.(png|jpg|jpeg|webp|gif)$/);
  if (safe === null) return null;
  try {
    return await readFile(join(root, DIR, safe[0]));
  } catch {
    return null;
  }
}
