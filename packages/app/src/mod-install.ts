/**
 * Installing a mod from a file (Options › Data): a .zip (unzipped with fflate) or a folder the browser lets the player
 * pick, read as a pack folder and checked as strictly as the game loads it, against the packs this game runs (its base
 * and add-ons): the manifest, its base, the mod API version (`engine`), every record and patch, the namespace rule, and
 * that every file its records and models name is in the mod. A refusal is a `ModRefused` whose message says why in the
 * player's words. A mod that needs an add-on the player can still add (the HGSS asset pack) installs without it, its
 * records into that add-on checked when it is turned on. The limits and the checks of models and pictures are
 * packages/game mod-files.ts, which `opensinnoh check` and `pack` run too. Mods are data and script IR (TypeScript is compiled to IR before packaging); the only code a mod
 * holds that runs is its Pokétch apps' `.js` modules (`poketchApps` records' `code`), and only in the mod sandbox
 * (packages/sandbox). Other code files are left out; the rest are stored as asset files and only read as data.
 */
import { Inflate } from 'fflate';
import { PackError, readPackFolder, satisfies, unmetAddons, type AddonNeed, type PackData, type PackManifest } from '@opensinnoh/core';
import { brokenPicture, checkReferences, inspectModFiles, loadGamePacks, MOD_LIMITS, modPackProblems, plainText, recordRefs, type GamePacks, type ModPicture, type ModProblem } from '@opensinnoh/game';
import { REGISTRIES } from '@opensinnoh/contracts';
import { scriptProblems } from '@opensinnoh/vm';
import { S } from './strings/index.ts';

/** A mod's files by path in its folder (`pack.json`, `models/a.gltf`). */
export type ModFiles = ReadonlyMap<string, Uint8Array>;

/** A checked mod: its pack data and the asset files to store. */
export interface CheckedMod {
  pack: PackData;
  assets: Map<string, Uint8Array>;
  /** The pictures the game would draw, their headers checked: `decodePictures` decodes them before the mod is kept. */
  pictures: ModPicture[];
}

/** Why a mod was not installed; the message is the player's. */
export class ModRefused extends Error {
  override readonly name = 'ModRefused';
}

/** The largest mod a player can install (all of its files, unpacked). */
export const MAX_MOD_MB = MOD_LIMITS.megabytes;
/** The most files a mod may hold (a .zip's directory entries and left-out files count). */
export const MAX_MOD_FILES = MOD_LIMITS.files;

/**
 * The add-ons the player can add to this game later (Options › Data): the HeartGold asset pack (importer
 * `HGSS_PACK`). A mod that needs one installs without it and stays off until it is added.
 */
export const IMPORTABLE_ADDONS: readonly string[] = ['hgss'];

/** The pack folder's own files (core `readPackFolder`); everything else is an asset. */
const PACK_FILES = new Set(['pack.json', 'data.json', 'patches.json', 'remove.json', 'scripts.ir']);
/**
 * Source code is never stored or run: a mod's TypeScript is compiled before it is packaged. A `.js` file is kept only
 * when a `poketchApps` record names it (the app's module, run in the sandbox).
 */
const CODE = /\.(?:[cm]?tsx?|[cm]js|jsx)$/i;

const refuse = (why: string): never => {
  throw new ModRefused(plainText(why));
};
/** Refuses the mod for the first of its problems, if it has any. */
const refuseFor = ([first]: readonly ModProblem[]): void => {
  if (first) refuse(S.modFiles.problem(first));
};

/** Leaves out what archivers and systems add (macOS's `__MACOSX`, `.DS_Store`, any dotfile), `node_modules` and code. */
const kept = (path: string) => !path.split('/').some((part) => part.startsWith('.') || part === '__MACOSX' || part === 'node_modules') && !CODE.test(path);

/**
 * The files with their common top folder taken off when the mod is inside one (as zipping a folder makes it), with
 * unsafe paths refused (`..`, absolute) and the total size limited.
 */
function rooted(entries: Iterable<[string, Uint8Array]>): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let bytes = 0;
  for (const [raw, data] of entries) {
    const path = raw.replace(/\\/g, '/');
    if (path.endsWith('/')) continue; // a directory entry
    if (path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').includes('..')) refuse(S.mods.unsafePath(raw));
    if (!kept(path)) continue;
    bytes += data.byteLength;
    if (bytes > MAX_MOD_MB * 1024 * 1024) refuse(S.mods.tooLarge(MAX_MOD_MB));
    files.set(path, data);
  }
  if (files.has('pack.json')) return files;
  const tops = new Set([...files.keys()].map((p) => p.split('/')[0]!));
  const [top] = tops;
  if (tops.size !== 1 || !files.has(`${top}/pack.json`)) return refuse(S.mods.noManifest);
  return new Map([...files].map(([p, d]) => [p.slice(top!.length + 1), d]));
}

/** An entry of a .zip as its directory (APPNOTE 4.3.12) declares it: `at` its own header, `size` its bytes in the .zip, `unpacked` those of the file. */
interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  size: number;
  unpacked: number;
  at: number;
}

/**
 * A .zip's files. Its directory is checked before anything is unpacked, so that a small file cannot freeze the page (a zip
 * bomb): the files are counted and their declared sizes summed, and no two may share bytes of the .zip. What an entry holds
 * beyond its declared size is not unpacked either (`unpack`).
 */
export function zipFiles(zip: Uint8Array): Map<string, Uint8Array> {
  if (zip.byteLength > MAX_MOD_MB * 1024 * 1024) refuse(S.mods.tooLarge(MAX_MOD_MB));
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const entries = zipEntries(zip, v);
  if (entries.length > MAX_MOD_FILES) refuse(S.mods.tooManyFiles(MAX_MOD_FILES));
  if (entries.reduce((n, e) => n + e.unpacked, 0) > MAX_MOD_MB * 1024 * 1024) refuse(S.mods.tooLarge(MAX_MOD_MB));
  let end = 0;
  const packed = new Map<ZipEntry, Uint8Array>();
  for (const e of [...entries].sort((a, b) => a.at - b.at)) {
    if (e.at < end || e.at + 30 > zip.byteLength || v.getUint32(e.at, true) !== 0x04034b50) refuse(S.modFiles.damaged(e.name));
    const from = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true);
    end = from + e.size;
    if (end > zip.byteLength) refuse(S.modFiles.damaged(e.name));
    packed.set(e, zip.subarray(from, end));
  }
  return rooted(
    entries.map((e): [string, Uint8Array] => {
      const bytes = unpack(e, packed.get(e)!);
      return bytes && crc32(bytes) === e.crc ? [e.name, bytes] : refuse(S.modFiles.damaged(e.name));
    }),
  );
}

/** The entries a .zip's directory lists; a file without one is refused, as is a ZIP64 archive, for over 4 GB or 65,535 files. */
function zipEntries(zip: Uint8Array, v: DataView): ZipEntry[] {
  let end = zip.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return refuse(S.mods.notZip);
  const utf8 = new TextDecoder();
  const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
  const entries: ZipEntry[] = [];
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (at + 46 > end || v.getUint32(at, true) !== 0x02014b50) return refuse(S.mods.notZip);
    const name = zip.subarray(at + 46, at + 46 + v.getUint16(at + 28, true));
    entries.push({
      name: v.getUint16(at + 8, true) & 0x800 ? utf8.decode(name) : latin1(name), // flag bit 11: UTF-8
      method: v.getUint16(at + 10, true),
      crc: v.getUint32(at + 16, true),
      size: v.getUint32(at + 20, true),
      unpacked: v.getUint32(at + 24, true),
      at: v.getUint32(at + 42, true),
    });
    at += 46 + name.length + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return entries;
}

/** Bytes given to the inflater at a time: they unpack to at most 1032 times as many, so it stops soon after the declared size. */
const INFLATE_STEP = 16 * 1024;

/** An entry's file, or null when it is not as long as declared or cannot be read. */
function unpack({ method, unpacked }: ZipEntry, packed: Uint8Array): Uint8Array | null {
  if (method === 0) return packed.length === unpacked ? packed.slice() : null;
  if (method !== 8) return null;
  const out = new Uint8Array(unpacked);
  let length = 0;
  const inflate = new Inflate((part) => {
    if (length + part.length <= unpacked) out.set(part, length);
    length += part.length;
  });
  try {
    for (let i = 0; i < packed.length && length <= unpacked; i += INFLATE_STEP) inflate.push(packed.subarray(i, i + INFLATE_STEP), i + INFLATE_STEP >= packed.length);
  } catch {
    return null;
  }
  return length === unpacked ? out : null;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

/** A picked folder's files (`<input webkitdirectory>`: each with its path from the picked folder). */
export async function folderFiles(files: readonly File[]): Promise<Map<string, Uint8Array>> {
  // Counted before a byte is read, without what is never stored (a mod kept in git has thousands of files in `.git`).
  const pathOf = (f: File) => f.webkitRelativePath || f.name;
  const wanted = files.filter((f) => kept(pathOf(f)));
  if (wanted.length > MAX_MOD_FILES) refuse(S.mods.tooManyFiles(MAX_MOD_FILES));
  const size = wanted.reduce((n, f) => n + f.size, 0);
  if (size > MAX_MOD_MB * 1024 * 1024) refuse(S.mods.tooLarge(MAX_MOD_MB));
  return rooted(await Promise.all(wanted.map(async (f): Promise<[string, Uint8Array]> => [pathOf(f), new Uint8Array(await f.arrayBuffer())])));
}

/** What a mod is checked against: the packs this game runs (its base game and add-ons) and the mods that come with it. */
export interface ModTarget {
  packs: readonly PackData[];
  engine: string;
  bundled: readonly string[];
}

/**
 * A mod's references into the add-ons it depends on that do not resolve, as `location: message` (`game`: the packs with
 * the mod and its add-ons). A mod installed before its add-on was added is checked so when it is turned on.
 */
export function addonRefErrors(game: GamePacks, mod: PackManifest): string[] {
  const spaces = Object.keys(mod.dependencies).filter((d) => d !== mod.base).map((d) => `${d}:`);
  if (!spaces.length) return [];
  const into = (message: string) => spaces.some((n) => message.slice(message.lastIndexOf(' ') + 1).startsWith(n));
  return checkReferences(game).filter((d) => d.severity === 'error' && into(d.message)).map((d) => `${d.location}: ${d.message}`);
}

const refErrors = (g: GamePacks) => checkReferences(g).filter((d) => d.severity === 'error').map((d) => `${d.location}: ${d.message}`);

/** What a mod names that is not in the game, as `location: message`: the errors `loaded` (the packs with the mod) has and `game` (without) has not. */
export function modRefErrors(game: GamePacks, loaded: GamePacks): string[] {
  const before = new Set(refErrors(game));
  return refErrors(loaded).filter((d) => !before.has(d));
}

/** Reads and checks a mod's files for this game; throws `ModRefused` with the reason. */
export function checkMod(files: ModFiles, target: ModTarget): CheckedMod {
  const text = new TextDecoder('utf-8', { fatal: true });
  let pack: PackData;
  try {
    pack = readPackFolder((path) => {
      const bytes = files.get(path);
      return bytes && text.decode(bytes);
    }, 'mod');
  } catch (e) {
    if (!files.has('pack.json')) return refuse(S.mods.noManifest);
    const message = (e as Error).message.replace(/^mod\//, '');
    return refuse(message.startsWith('pack.json') ? S.mods.badManifest(message.replace(/^pack\.json: /, '')) : S.mods.badFile(message));
  }
  refuseFor(modPackProblems(pack));
  const { id, name, base, engine } = pack.manifest;
  const games = target.packs.filter((p) => p.manifest.base === undefined && !p.manifest.cosmetic && !p.manifest.addon).map((p) => p.manifest.id);
  if (base === undefined) refuse(S.mods.notAMod(name));
  if (!games.includes(base!)) refuse(S.mods.otherBase(name, base!, games.join(', ')));
  let fits: boolean;
  try {
    fits = satisfies(target.engine, engine);
  } catch {
    return refuse(S.mods.badManifest(`engine "${engine}" is not a version range`));
  }
  if (!fits) refuse(S.mods.engine(name, engine, target.engine));
  if (target.bundled.includes(id)) refuse(S.mods.bundled(name));
  if (target.packs.some((p) => p.manifest.id === id) || IMPORTABLE_ADDONS.includes(id)) refuse(S.mods.badManifest(`its id ${id} is the id of a pack this game runs`));

  // A mod builds on its base game and add-ons only, never on another mod (mods come and go one by one). An add-on the
  // player can still add may be missing (or at another version): the mod installs and stays off until it is added.
  const missing = Object.keys(pack.manifest.dependencies).filter((d) => !target.packs.some((p) => p.manifest.id === d) && !IMPORTABLE_ADDONS.includes(d));
  if (missing.length) refuse(S.mods.needsPack(name, missing.join(', ')));
  let unmet: AddonNeed[];
  try {
    for (const range of Object.values(pack.manifest.dependencies)) satisfies('0.0.0', range); // throws for what is no range
    unmet = unmetAddons(pack.manifest, target.packs.map((p) => p.manifest));
  } catch (e) {
    return refuse(S.mods.badManifest(`its dependencies: ${(e as Error).message}`));
  }
  /** A record or file of an add-on the game lacks: checked when the mod is turned on with it, not here. */
  const later = (ref: string) => unmet.some((n) => ref.startsWith(`${n.id}:`));
  const dependencies = Object.fromEntries(Object.entries(pack.manifest.dependencies).filter(([d]) => !unmet.some((n) => n.id === d)));
  const checked: PackData = unmet.length ? { ...pack, manifest: { ...pack.manifest, dependencies } } : pack;

  // Everything the game checks when it loads the mod: records, patches, labels, the namespace rule, dependencies.
  let loaded;
  try {
    loaded = loadGamePacks([...target.packs, checked]);
  } catch (e) {
    if (!(e instanceof PackError)) throw e;
    const detail = e.message.replace(new RegExp(`^${id}: `), '');
    if (detail.includes("outside the mod's namespace")) refuse(S.mods.namespace(name, detail));
    if (detail.includes(' requires ')) refuse(S.mods.badManifest(detail));
    return refuse(S.mods.badData(name, detail));
  }
  // Every reference resolves as `opensinnoh check` sees it: what the mod adds or changes names nothing the game lacks.
  // Only the errors the mod brings count (the base game's own data is checked by its import).
  const game = loadGamePacks(target.packs);
  const broken = modRefErrors(game, loaded).filter((d) => !later(d.slice(d.lastIndexOf(' ') + 1)));
  if (broken.length) refuse(S.mods.brokenRefs(name, broken.slice(0, 3).join('; ')));
  // What a script does wrong would stop the game when the player gets there.
  const wrong = scriptProblems(pack.scripts.labels).filter((p) => p.severity === 'error').map((p) => `${p.location}: ${p.message}`);
  if (wrong.length) refuse(S.mods.badData(name, wrong.slice(0, 3).join('; ')));
  // A file of another pack is named only as the game's own records name it: the import has those, and nothing else
  // of the game can be checked here.
  const gameFiles = new Set<string>();
  for (const registry of REGISTRIES) for (const record of game.registries[registry].values()) for (const use of recordRefs(registry, record as never)) if (use.to === 'assets') gameFiles.add(use.id);
  const own = `${id}:`;
  const apps = new Set([...loaded.registries.poketchApps.values()].filter((a) => a.code.startsWith(own)).map((a) => a.code.slice(own.length)));
  const assets = new Map([...files].filter(([path]) => !PACK_FILES.has(path) && (!path.endsWith('.js') || apps.has(path))));
  // Its records name its own files by `<id>:<path>`; each must be in the mod.
  for (const registry of REGISTRIES) {
    for (const record of loaded.registries[registry].values()) {
      for (const use of recordRefs(registry, record as never)) {
        if (use.to !== 'assets') continue;
        if (use.id.startsWith(own)) {
          if (!assets.has(use.id.slice(own.length))) refuse(S.mods.missingFile(name, use.id.slice(own.length)));
        } else if (!gameFiles.has(use.id) && !later(use.id)) refuse(S.mods.gameFile(name, use.id));
      }
    }
  }
  const { pictures, problems } = inspectModFiles(id, loaded.registries, (path) => assets.get(path));
  refuseFor(problems);
  return { pack, assets, pictures };
}

/**
 * Decodes a mod's pictures, one after the other, so that a damaged one is refused here and not in the middle of the game.
 * Their sizes are checked already (`inspectModFiles`), so none asks for more memory than one drawn picture may.
 */
export async function decodePictures(pictures: readonly ModPicture[], decode: (blob: Blob) => Promise<{ close(): void }> = createImageBitmap): Promise<void> {
  for (const picture of pictures) {
    try {
      (await decode(new Blob([picture.bytes as Uint8Array<ArrayBuffer>], { type: picture.type }))).close();
    } catch {
      refuseFor([brokenPicture(picture)]);
    }
  }
}
