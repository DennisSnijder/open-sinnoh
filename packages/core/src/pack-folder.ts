import { parseIR } from './ir.ts';
import { validateManifest, PackError, type PackData, type RecordPatch, type RegistryRecord } from './packs.ts';
import type { Id } from './ids.ts';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Reads a pack folder through `read(path)` (undefined = missing). Files: pack.json (required),
 * data.json, scripts.ir, patches.json, remove.json. Assets are read separately by AssetRef. A file of the wrong shape (data.json
 * not an object of record lists, a patch or removal that is not an object with its fields) is a PackError naming it; the
 * records and patch operations themselves are checked when the packs load.
 */
export function readPackFolder(read: (path: string) => string | undefined, where: string): PackData {
  const json = <T>(path: string, fallback: T): T => {
    const text = read(path);
    if (text === undefined) return fallback;
    try {
      return JSON.parse(text) as T;
    } catch (e) {
      throw new PackError(`${where}/${path}: ${(e as Error).message}`);
    }
  };
  const manifestText = read('pack.json');
  if (manifestText === undefined) throw new PackError(`${where}: missing pack.json`);
  const manifest = validateManifest(json('pack.json', null), `${where}/pack.json`);
  const registries = json<unknown>('data.json', {});
  if (!isObject(registries)) throw new PackError(`${where}/data.json: must be an object of registry names to record lists`);
  for (const [name, records] of Object.entries(registries)) {
    if (!Array.isArray(records)) throw new PackError(`${where}/data.json: registry ${name} must be an array`);
    records.forEach((r: unknown, i) => {
      if (!isObject(r) || typeof r.id !== 'string') throw new PackError(`${where}/data.json: ${name}[${i}] must be a record with a string id`);
    });
  }
  /** A list of objects with these fields (`what`: one of them, in words). */
  const list = <T>(path: string, what: string, fields: Record<string, 'string' | 'array'>): T[] => {
    const value = json<unknown>(path, []);
    if (!Array.isArray(value)) throw new PackError(`${where}/${path}: must be an array`);
    value.forEach((v: unknown, i) => {
      const bad = !isObject(v) || Object.entries(fields).some(([k, type]) => (type === 'array' ? !Array.isArray(v[k]) : typeof v[k] !== type));
      if (bad) throw new PackError(`${where}/${path}: [${i}] must be ${what} {${Object.entries(fields).map(([k, t]) => `${k}: ${t}`).join(', ')}}`);
    });
    return value as T[];
  };
  const ir = read('scripts.ir');
  return {
    manifest,
    registries: registries as Record<string, RegistryRecord[]>,
    scripts: ir === undefined ? { labels: {} } : parseIR(ir, `${where}/scripts.ir`),
    patches: list<RecordPatch>('patches.json', 'a patch', { registry: 'string', id: 'string', operations: 'array' }),
    remove: list<{ registry: string; id: Id }>('remove.json', 'a removal', { registry: 'string', id: 'string' }),
    provenance: 'original',
  };
}

/** Resolves a relative URI against a pack path's directory (`models/a.gltf` + `../t.png` → `t.png`). */
export function resolvePackPath(base: string, uri: string): string {
  const parts = base.split('/').slice(0, -1);
  for (const seg of uri.split('/')) {
    if (seg === '..') {
      if (parts.length === 0) throw new Error(`asset path ${uri} escapes its pack (from ${base})`);
      parts.pop();
    } else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/');
}
