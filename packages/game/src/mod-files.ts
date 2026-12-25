/**
 * What a mod may hold, beyond records that load: the limits on its size, its texts, its Pokétch apps, its models and its
 * pictures. The app checks them when a player installs a mod (mod-install.ts), and `opensinnoh check` and `pack` check
 * the same here, so an author hears of a problem first. docs/modding.md (Limits) lists them.
 *
 * A picture's kind and size are read from its first bytes, before anything decodes it: a file of a few hundred bytes can
 * declare a picture of many gigabytes. Decoding is the caller's (`ModPicture`): the browser's decoder in the app, zlib in
 * the CLI.
 */
import { deeperThan, resolvePackPath, type PackData } from '@opensinnoh/core';
import { REGISTRIES, type RegistryName } from '@opensinnoh/contracts';
import { recordRefs } from './record-schemas.ts';

export const MOD_LIMITS = {
  /** All of a mod's files, unpacked, in MB. */
  megabytes: 256,
  files: 10_000,
  /** Characters of the manifest's texts, which the player's lists and messages show. */
  name: 40,
  author: 40,
  description: 300,
  /** A picture's longest side, in pixels: what every WebGL 2 phone draws. */
  pictureSide: 4096,
  /** Pokétch apps: each runs in a Worker of its own from the start of the game. */
  apps: 16,
  /** How deep lists and objects may be nested in data.json, patches.json and a model (the base game's records reach about 10). */
  nesting: 64,
} as const;

/** What is wrong with a mod: `message` says it in English and names the file; `kind` is for other languages. */
export type ModProblem = { message: string; path: string } & (
  | { kind: 'text'; field: 'name' | 'author' | 'description'; length: number; max: number }
  | { kind: 'characters'; field: 'name' | 'author' | 'description' }
  | { kind: 'apps'; count: number; max: number }
  | { kind: 'nesting'; max: number }
  /** `path` (a model) names a file that is not in the mod. */
  | { kind: 'missing'; file: string }
  /** `path` (a model) names a place outside the mod: a web address, or a path that leaves its folder. */
  | { kind: 'outside'; file: string }
  | { kind: 'model' }
  /** A material's `extras.lantern.glow` that is none of `GLOWS`. */
  | { kind: 'glow'; material: string }
  | { kind: 'short'; of: string }
  | { kind: 'picture' }
  | { kind: 'pictureSize'; width: number; height: number; max: number }
  | { kind: 'pictureBroken' }
);

/** A picture the game would decode: a file, or one inside a model (`path` then names the model). */
export interface ModPicture {
  path: string;
  bytes: Uint8Array;
  type: 'image/png' | 'image/jpeg';
}

/** Control characters and the ones that turn the direction of the text around them: in a name they rewrite our own words beside it. */
const ODD_CHARACTERS = /[\p{Cc}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/gu;
/** A message that quotes a mod's files, on one line and in one direction. */
export const plainText = (text: string): string => text.replace(ODD_CHARACTERS, ' ');

/** What is wrong with a mod's manifest and records before its packs load (loading walks them, and very deep ones overflow the stack). */
export function modPackProblems(mod: PackData): ModProblem[] {
  const out: ModProblem[] = [];
  const path = 'pack.json';
  for (const field of ['name', 'author', 'description'] as const) {
    const text = mod.manifest[field];
    if (text === undefined) continue;
    const length = [...text].length;
    const max = MOD_LIMITS[field];
    if (!text.trim()) out.push({ kind: 'text', path, field, length: 0, max, message: `${path}: the ${field} is empty` });
    else if (length > max) out.push({ kind: 'text', path, field, length, max, message: `${path}: the ${field} is ${length} characters long, and ${max} is the most` });
    if (plainText(text) !== text) out.push({ kind: 'characters', path, field, message: `${path}: the ${field} holds a line break or another character that is not plain text` });
  }
  const max = MOD_LIMITS.nesting;
  for (const [file, value] of [['data.json', mod.registries], ['patches.json', mod.patches]] as const) {
    if (deeperThan(value, max)) out.push({ kind: 'nesting', path: file, max, message: `${file}: lists and objects are nested more than ${max} deep` });
  }
  const count = mod.registries.poketchApps?.length ?? 0;
  if (count > MOD_LIMITS.apps) out.push({ kind: 'apps', path: 'data.json', count, max: MOD_LIMITS.apps, message: `data.json: ${count} Pokétch apps, and ${MOD_LIMITS.apps} is the most for one mod` });
  return out;
}

/** What a material's `extras.lantern.glow` may say (contracts records.ts, Model). */
const GLOWS = ['lamp', 'window'] as const;

/** The registries whose files are not pictures; every other record field that names a file names a picture. */
const NOT_PICTURES: Partial<Record<RegistryName, 'model' | 'other'>> = { models: 'model', poketchApps: 'other', sequences: 'other', waveArchives: 'other' };

/**
 * The files the game reads of mod `id`, from the records of the packs loaded with it (`<id>:<path>`) and what its models
 * name, each checked: a model is glTF 2.0 with its buffers whole, a picture is a PNG or JPEG of a size to draw. `read`
 * gives a file's bytes; it throws for a record's file that is not there. The pictures are still to be decoded.
 */
export function inspectModFiles(id: string, registries: Record<RegistryName, ReadonlyMap<string, unknown>>, read: (path: string) => Uint8Array | undefined): { files: string[]; pictures: ModPicture[]; problems: ModProblem[] } {
  const files = new Set<string>();
  const pictures = new Map<string, ModPicture>();
  const problems: ModProblem[] = [];
  const picture = (path: string, bytes: Uint8Array, key = path) => {
    if (pictures.has(key)) return;
    const head = pictureHead(bytes);
    const max = MOD_LIMITS.pictureSide;
    if (!head) problems.push({ kind: 'picture', path, message: `${path}: the picture is not a PNG or JPEG file` });
    else if (head.width > max || head.height > max) problems.push({ kind: 'pictureSize', path, width: head.width, height: head.height, max, message: `${path}: the picture is ${head.width}×${head.height} pixels, and ${max}×${max} is the most` });
    else pictures.set(key, { path, bytes, type: head.type });
  };
  const model = (path: string, bytes: Uint8Array) => {
    const gltf = readGltf(bytes);
    if (!gltf) return void problems.push({ kind: 'model', path, message: `${path}: the model is not a glTF 2.0 file (.gltf with its JSON, not .glb)` });
    const max = MOD_LIMITS.nesting;
    if (deeperThan(gltf, max)) return void problems.push({ kind: 'nesting', path, max, message: `${path}: lists and objects are nested more than ${max} deep` });
    /** What a buffer or picture of the model names: a file of the mod, or bytes in the model itself; null once a problem is noted. */
    const named = (uri: string): { file: string; bytes: Uint8Array } | null => {
      const data = /^data:[^,]*;base64,/i.exec(uri);
      if (data) return { file: path, bytes: fromBase64(uri.slice(data[0].length)) };
      let file: string | null = null;
      if (!/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(uri)) {
        try {
          file = resolvePackPath(path, decodeURIComponent(uri));
        } catch {
          file = null; // a path that leaves the mod, or a bad escape
        }
      }
      if (file === null) return problems.push({ kind: 'outside', path, file: uri, message: `${path}: it names ${uri}, which is not a file of the mod` }), null;
      const found = read(file);
      if (!found) return problems.push({ kind: 'missing', path, file, message: `${path}: it names ${file}, which is not in the mod` }), null;
      files.add(file);
      return { file, bytes: found };
    };
    for (const m of gltf.materials) {
      const glow = inside(inside(m.extras, 'lantern'), 'glow');
      if (glow !== undefined && !GLOWS.includes(glow as never)) problems.push({ kind: 'glow', path, material: m.name ?? '', message: `${path}: the material ${m.name ?? ''} has a glow that is not one of ${GLOWS.join(', ')}` });
    }
    const buffers = gltf.buffers.map((b) => {
      const at = b.uri === undefined ? null : named(b.uri);
      if (at && at.bytes.byteLength < b.byteLength) problems.push({ kind: 'short', path: at.file, of: path, message: `${at.file}: the file is cut off (${at.bytes.byteLength} bytes of the ${b.byteLength} that ${path} reads)` });
      return at?.bytes;
    });
    gltf.images.forEach((image, i) => {
      if (image.uri !== undefined) {
        const at = named(image.uri);
        if (at) picture(at.file, at.bytes, at.file === path ? `${path}#${i}` : at.file);
        return;
      }
      const view = gltf.bufferViews[image.bufferView ?? -1];
      const from = view?.byteOffset ?? 0;
      picture(path, (view && buffers[view.buffer]?.subarray(from, from + view.byteLength)) ?? new Uint8Array(), `${path}#${i}`);
    });
  };

  const own = `${id}:`;
  for (const registry of REGISTRIES) {
    for (const record of registries[registry].values()) {
      for (const use of recordRefs(registry, record as never)) {
        if (use.to !== 'assets' || !use.id.startsWith(own)) continue;
        const path = use.id.slice(own.length);
        const seen = files.has(path);
        const bytes = read(path);
        if (!bytes) throw new Error(`the caller's read gave nothing for ${use.id}`);
        files.add(path);
        const kind = NOT_PICTURES[registry] ?? 'picture';
        if (kind === 'picture') picture(path, bytes);
        else if (kind === 'model' && !seen) model(path, bytes);
      }
    }
  }
  return { files: [...files].sort(), pictures: [...pictures.values()], problems };
}

/** The problem of a picture its decoder refused. */
export const brokenPicture = ({ path }: ModPicture): ModProblem => ({ kind: 'pictureBroken', path, message: `${path}: the picture is damaged and cannot be read` });

/** The parts of a glTF 2.0 the check reads, or null for anything else. */
interface GltfParts {
  materials: { name?: string; extras?: unknown }[];
  buffers: { uri?: string; byteLength: number }[];
  images: { uri?: string; bufferView?: number }[];
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number }[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const inside = (v: unknown, name: string): unknown => (isObject(v) ? v[name] : undefined);

function readGltf(bytes: Uint8Array): GltfParts | null {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (!isObject(json) || !isObject(json.asset) || typeof json.asset.version !== 'string' || !/^2\.\d+$/.test(json.asset.version)) return null;
  const list = (v: unknown, ok: (o: Record<string, unknown>) => boolean) => (v === undefined ? [] : Array.isArray(v) && v.every((o) => isObject(o) && ok(o)) ? v : null);
  const text = (v: unknown) => v === undefined || typeof v === 'string';
  const count = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
  const buffers = list(json.buffers, (b) => text(b.uri) && count(b.byteLength));
  const images = list(json.images, (m) => text(m.uri) && (m.bufferView === undefined || count(m.bufferView)));
  const bufferViews = list(json.bufferViews, (v) => count(v.buffer) && count(v.byteLength) && (v.byteOffset === undefined || count(v.byteOffset)));
  const materials = list(json.materials, (m) => text(m.name));
  return buffers && images && bufferViews && materials ? ({ ...json, buffers, images, bufferViews, materials } as GltfParts) : null;
}

/** Base64's bytes; none when it is not base64 (whoever reads them says what is wrong with an empty file). */
function fromBase64(text: string): Uint8Array {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
}

/** A PNG's or JPEG's kind and size from its header, without decoding it; null for anything else (or a size of 0). */
export function pictureHead(bytes: Uint8Array): { type: ModPicture['type']; width: number; height: number } | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const of = (type: ModPicture['type'], width: number, height: number) => (width && height ? { type, width, height } : null);
  // PNG: its signature, then the IHDR chunk (13 bytes) with the size first.
  if (v.byteLength >= 33 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) {
    return v.getUint32(8) === 13 && v.getUint32(12) === 0x49484452 ? of('image/png', v.getUint32(16), v.getUint32(20)) : null;
  }
  // JPEG: marker after marker (each with its length) to the first start of frame, which holds the size.
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 <= v.byteLength; ) {
    if (v.getUint8(at) !== 0xff) return null;
    const marker = v.getUint8(at + 1);
    if (marker === 0xff) {
      at++; // fill bytes
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return of('image/jpeg', v.getUint16(at + 7), v.getUint16(at + 5));
    at += 2 + v.getUint16(at + 2);
  }
  return null;
}
