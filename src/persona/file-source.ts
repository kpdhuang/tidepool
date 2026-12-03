import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Persona, PersonaMode } from './types.js';

interface PersonaManifest {
  id: string;
  name: string;
  invariants: string[];
  modes: Record<PersonaMode, string>;
}

const MODES: readonly PersonaMode[] = ['companion', 'assistant', 'visitor'];

/**
 * 从目录加载人格：persona.json 只放元信息，模式正文放独立 markdown。
 * 这样改语气不用碰代码，人格可版本化、可审阅。
 */
export async function loadPersonaFromDir(dir: string): Promise<Persona> {
  const manifest = JSON.parse(await readFile(join(dir, 'persona.json'), 'utf8')) as PersonaManifest;
  const modes = {} as Record<PersonaMode, string>;

  for (const mode of MODES) {
    const file = manifest.modes[mode];
    if (typeof file !== 'string' || file.length === 0) {
      if (mode === 'visitor') {
        modes.visitor = modes.companion ?? '';
        continue;
      }
      throw new Error(`人格清单缺少 ${mode} 对应的文件名`);
    }
    modes[mode] = (await readFile(join(dir, file), 'utf8')).trim();
  }

  return {
    id: manifest.id,
    name: manifest.name,
    invariants: manifest.invariants,
    modes,
  };
}
