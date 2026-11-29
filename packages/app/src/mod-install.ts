/**
 * Installing a mod from a file (Options › DATA): a .zip (unzipped with fflate) or a folder the browser lets the player
 * pick, read as a pack folder and checked as strictly as the game loads it, against the packs this game runs (its base
 * and add-ons): the manifest, its base, the mod API version (`engine`), every record and patch, the namespace rule, and
 * that every file its records and models name is in the mod. A refusal is a `ModRefused` whose message says why in the
 * player's words. A mod that needs an add-on the player can still add (the HGSS asset pack) installs without it, its
 * records into that add-on checked when it is turned on. Mods are data and script IR (TypeScript is compiled to IR before packaging); the only code a mod
 * holds that runs is its Pokétch apps' `.js` modules (`poketchApps` records' `code`), and only in the mod sandbox
 * (packages/sandbox). Other code files are left out; the rest are stored as asset files and only read as data.
 */
import { unzipSync } from 'fflate';
import { PackError, readPackFolder, satisfies, unmetAddons, type AddonNeed, type PackData, type PackManifest } from '@opensinnoh/core';
import { checkReferences, loadGamePacks, recordRefs, type GamePacks } from '@opensinnoh/game';
import { REGISTRIES } from '@opensinnoh/contracts';
import { resolvePackPath } from '@opensinnoh/render';
import { S } from './strings/index.ts';

/** A mod's files by path in its folder (`pack.json`, `models/a.gltf`). */
export type ModFiles = ReadonlyMap<string, Uint8Array>;

/** A checked mod: its pack data and the asset files to store. */
export interface CheckedMod {
  pack: PackData;
  assets: Map<string, Uint8Array>;
}

/** Why a mod was not installed; the message is the player's. */
export class ModRefused extends Error {
  override readonly name = 'ModRefused';
}

/** The largest mod a player can install (all of its files, unpacked). */
export const MAX_MOD_MB = 256;
/** The most files a mod's .zip may hold (directory entries and left-out files count). */
export const MAX_MOD_FILES = 10_000;

/**
 * The add-ons the player can add to this game later (Options › DATA): the HeartGold/SoulSilver asset pack (importer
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
  throw new ModRefused(why);
};

/** Leaves out what archivers and systems add (macOS's `__MACOSX`, `.DS_Store`, any dotfile) and code. */
const kept = (path: string) => !path.split('/').some((part) => part.startsWith('.') || part === '__MACOSX') && !CODE.test(path);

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

/**
 * A .zip's files. The sizes its directory declares are summed and the entries counted before anything is inflated, so
 * a small file that unpacks to gigabytes (a zip bomb) is refused first; fflate inflates each entry into a buffer of its
 * declared size, so an entry cannot unpack to more than it declares.
 */
export function zipFiles(zip: Uint8Array): Map<string, Uint8Array> {
  if (zip.byteLength > MAX_MOD_MB * 1024 * 1024) refuse(S.mods.tooLarge(MAX_MOD_MB));
  let entries: Record<string, Uint8Array>;
  let declared = 0;
  let count = 0;
  try {
    entries = unzipSync(zip, {
      filter: (file) => {
        if (++count > MAX_MOD_FILES) refuse(S.mods.tooManyFiles(MAX_MOD_FILES));
        declared += file.originalSize;
        if (declared > MAX_MOD_MB * 1024 * 1024) refuse(S.mods.tooLarge(MAX_MOD_MB));
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ModRefused) throw e;
    return refuse(S.mods.notZip);
  }
  return rooted(Object.entries(entries));
}

/** A picked folder's files (`<input webkitdirectory>`: each with its path from the picked folder). */
export async function folderFiles(files: readonly File[]): Promise<Map<string, Uint8Array>> {
  const size = files.reduce((n, f) => n + f.size, 0);
  if (size > MAX_MOD_MB * 1024 * 1024) refuse(S.mods.tooLarge(MAX_MOD_MB));
  return rooted(await Promise.all(files.map(async (f): Promise<[string, Uint8Array]> => [f.webkitRelativePath || f.name, new Uint8Array(await f.arrayBuffer())])));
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
  const errors = (g: GamePacks) => checkReferences(g).filter((d) => d.severity === 'error').map((d) => `${d.location}: ${d.message}`);
  const before = new Set(errors(game));
  const broken = errors(loaded).filter((d) => !before.has(d) && !later(d.slice(d.lastIndexOf(' ') + 1)));
  if (broken.length) refuse(S.mods.brokenRefs(name, broken.slice(0, 3).join('; ')));
  // A file of another pack is named only as the game's own records name it: the import has those, and nothing else
  // of the game can be checked here.
  const gameFiles = new Set<string>();
  for (const registry of REGISTRIES) for (const record of game.registries[registry].values()) for (const use of recordRefs(registry, record as never)) if (use.to === 'assets') gameFiles.add(use.id);
  const own = `${id}:`;
  const apps = new Set([...loaded.registries.poketchApps.values()].filter((a) => a.code.startsWith(own)).map((a) => a.code.slice(own.length)));
  const assets = new Map([...files].filter(([path]) => !PACK_FILES.has(path) && (!path.endsWith('.js') || apps.has(path))));
  // Its records name its own files by `<id>:<path>`; each must be in the mod, as must the files its glTF models name.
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
  for (const [path, bytes] of assets) {
    if (!path.endsWith('.gltf')) continue;
    let json: { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
    try {
      json = JSON.parse(text.decode(bytes)) as typeof json;
    } catch (e) {
      return refuse(S.mods.badFile(`${path}: ${(e as Error).message}`));
    }
    for (const { uri } of [...(json.buffers ?? []), ...(json.images ?? [])]) {
      if (!uri || uri.startsWith('data:')) continue;
      let file: string;
      try {
        file = resolvePackPath(path, decodeURIComponent(uri));
      } catch {
        return refuse(S.mods.unsafePath(`${path}: ${uri}`));
      }
      if (!assets.has(file)) refuse(S.mods.missingFile(name, file));
    }
  }
  return { pack, assets };
}
