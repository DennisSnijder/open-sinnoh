/**
 * Where packs come from:
 * - dev/replay (`?packs=a,b`): the opensinnoh dev server (`pnpm opensinnoh dev <pack>...`, packages/cli plugin.ts)
 *     GET /__opensinnoh/packs.json[?packs=a,b] → { packs: PackData[] }, GET /__opensinnoh/assets/<pack>/<path>,
 *     GET /__opensinnoh/check?packs=a,b → what is wrong with them, as text
 * - ROM: the imported base pack in IndexedDB (PackData JSON plus asset blobs, store.ts).
 * - the demo (`?demo`): an original base pack built into the app as static files (tools/demo-pack.ts), its folder:
 *     GET /demo/<hash>/files.json → { files: string[] }, GET /demo/<hash>/<path> → a file of the pack (pack.json, …)
 *   (the hash is of the files: a new demo is a new folder, never a stale one; sw.js caches it once played).
 * Mods (packs with a `base`) for the base: the original mods bundled into the build (bundled-mods.ts, those whose base
 * is the imported or demo base), those the player installed on this device (mods-db.ts, both), plus, in dev builds, those the dev server serves
 * (later wins on the same id: an installed mod over a bundled one, a served one over both, so it can be edited live).
 * Assets: each pack's files from where that pack came from (an AssetRef names its pack: `<pack>:<path>`).
 */
import { ENGINE_VERSION } from '@opensinnoh/game';
import { readPackFolder, unmetAddons, type AddonNeed, type PackData } from '@opensinnoh/core';
import type { AssetRef, AssetSource } from '@opensinnoh/contracts';
import { BUNDLED_ASSETS, BUNDLED_MODS } from './bundled-mods.ts';
import { StaleBuildError } from './chunk.ts';
import type { GameScope } from './game-scope.ts';
import { checkMod, decodePictures, type CheckedMod, type ModFiles } from './mod-install.ts';
import { deleteInstalled, listInstalled, openModsDb, putInstalled, readInstalled, readInstalledFile } from './mods-db.ts';
import { rememberedMods, storedMods, storeMods } from './mods-store.ts';
import { batchedReader, connect, ImportIncompleteError, readFile, storedFiles, PACK_DATA_PATH, type Connection } from './store.ts';

/** Where a mod comes from: the build, this device, or a running dev server. */
export type ModOrigin = 'bundled' | 'installed' | 'dev';

export interface ModInfo {
  id: string;
  name: string;
  version: string;
  author?: string;
  description?: string;
  source: ModOrigin;
  /** The add-ons it depends on that this game lacks (or has at another version): it cannot be turned on until it has them. */
  needs: AddonNeed[];
  /** The demo mod (`DEMO_MOD`) outside development: Options does not list it. */
  hidden?: true;
}

/** The bundled mod that shows what one is and that the tests use: players are not offered it. */
export const DEMO_MOD = 'platinum-demo';

/** The mods installed on this device for this game (mods-db.ts). */
export interface ModInstalls {
  /** Reads and checks a mod's files against this game's packs (throws `ModRefused` with the reason). */
  check(files: ModFiles): Promise<CheckedMod>;
  /** Keeps a checked mod, replacing an installed one with its id; returns the version it replaced, or null. */
  put(mod: Omit<CheckedMod, 'pictures'>): Promise<string | null>;
  /** An installed mod with its files, to put it back after a new version failed; null when it is not installed. */
  read(id: string): Promise<{ pack: PackData; assets: Map<string, Uint8Array> } | null>;
  remove(id: string): Promise<void>;
}

export interface PackSource {
  label: string;
  /** The game whose saves and game settings these are (game-scope.ts): null for the imported game and dev packs, the demo's base pack id. */
  scope: GameScope;
  /** Mods enabled when the app opens (dev: the mod packs named in the URL; imported and demo: the ones last turned on, mods-store.ts). */
  initialMods: readonly string[];
  /** The imported base pack and its import's key (checked-import.ts); none for packs that come from a server. */
  imported?: { pack: PackData; key: string };
  /** Keeps the mods that are on for the next visit (not for dev packs: the dev URL names its own). */
  remember?(mods: readonly string[]): string | null;
  /** The base pack(s) plus the given mods (and their dependencies). */
  load(mods: readonly string[]): Promise<PackData[]>;
  /** Mods that fit this base. */
  mods(): Promise<ModInfo[]>;
  installs: ModInstalls;
  assets: AssetSource;
}

const DEV = '/__opensinnoh';

/**
 * A fetch that asks once more, a second later, when the connection failed (fetch's TypeError): the files of the demo
 * and of the bundled mods come over the network as they are needed until sw.js has them all, so one drop on a phone
 * stopped the game (OPEN-SINNOH-H).
 */
const retried =
  (request: typeof fetch): typeof fetch =>
  async (...args) => {
    try {
      return await request(...args);
    } catch (e) {
      if (!(e instanceof TypeError)) throw e;
      console.warn(`GET ${String(args[0])} failed, retrying once:`, e.message);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return request(...args);
    }
  };

async function fetchOk(url: string, request: typeof fetch = fetch): Promise<Response> {
  const res = await request(url);
  if (!res.ok) throw new Error(`GET ${url}: ${res.status} ${await res.text()}`);
  return res;
}

async function devPacks(ids?: readonly string[]): Promise<PackData[]> {
  const query = ids ? `?packs=${ids.map(encodeURIComponent).join(',')}` : '';
  const res = await fetch(`${DEV}/packs.json${query}`);
  // Not served while a mod does not build: the answer says which file and why, which the game shows as it is.
  if (!res.ok) throw new Error((await res.text()) || `GET ${res.url}: ${res.status}`);
  return ((await res.json()) as { packs: PackData[] }).packs;
}

/** What is wrong with packs the dev server serves, as `opensinnoh check` finds it on them; empty when nothing is. */
export async function devProblems(ids: readonly string[]): Promise<string> {
  return (await fetchOk(`${DEV}/check?packs=${ids.map(encodeURIComponent).join(',')}`)).text();
}

/**
 * All packs the dev server serves, or [] when there is none: a production build, which never asks (`opensinnoh dev`
 * always serves a dev build, and a start must not wait on the network), or a dev build whose request fails at the
 * network level or answers 404. Any other failure (5xx, a body that is not the pack list) throws.
 */
export async function devPacksIfServed(get: typeof fetch = fetch): Promise<PackData[]> {
  if (!import.meta.env.DEV) return [];
  const url = `${DEV}/packs.json`;
  let res: Response;
  try {
    // Asking for JSON only keeps SPA fallbacks (vite preview) from answering with index.html.
    res = await get(url, { headers: { accept: 'application/json' } });
  } catch (e) {
    if (e instanceof TypeError) return []; // fetch's network error
    throw e;
  }
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`GET ${url}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`GET ${url}: not JSON (${res.headers.get('content-type') ?? 'no content type'})`);
  }
  const packs = (body as { packs?: unknown } | null)?.packs;
  if (!Array.isArray(packs)) throw new Error(`GET ${url}: no "packs" list`);
  return packs as PackData[];
}

/** A mod as the list shows it; `packs`: the base games and add-ons it could load with. */
const info = (p: PackData, source: ModOrigin, packs: readonly PackData[]): ModInfo => {
  const { id, name, version, author, description } = p.manifest;
  const needs = unmetAddons(p.manifest, packs.map((q) => q.manifest));
  const hidden = source === 'bundled' && id === DEMO_MOD && !import.meta.env.DEV;
  return { id, name, version, ...(author !== undefined ? { author } : {}), ...(description !== undefined ? { description } : {}), source, needs, ...(hidden ? { hidden: true as const } : {}) };
};

type Catalog = Map<string, { pack: PackData; source: ModOrigin }>;

/** The mods for these bases by id, from each origin in turn (a later origin replaces an earlier one's mod with its id). */
function catalogOf(origins: readonly [ModOrigin, readonly PackData[]][], bases: readonly string[]): Catalog {
  const all: Catalog = new Map();
  for (const [source, packs] of origins) for (const pack of packs) if (pack.manifest.base !== undefined && bases.includes(pack.manifest.base)) all.set(pack.manifest.id, { pack, source });
  return all;
}

/** The enabled mod list after toggling one mod on or off (order of enabling kept, no duplicates). */
export function toggleMod(enabled: readonly string[], id: string, on: boolean): string[] {
  const rest = enabled.filter((m) => m !== id);
  return on ? [...rest, id] : rest;
}

/** The enabled mods in load order after `id` changed places with the one before it (`up`) or after it. */
export function moveMod(order: readonly string[], id: string, up: boolean): string[] {
  const out = [...order];
  const at = out.indexOf(id);
  out.splice(up ? at - 1 : at + 1, 0, ...out.splice(at, 1));
  return out;
}

/**
 * Mods for one base pack: `bundled` mods, then `installed()` ones, then `served()` ones (a later one wins on the same id).
 * `load([])` is the base (with its add-ons) alone; `load(ids)` appends those mods, failing on an unknown id.
 * Order: base, add-ons, the bundled mods, then the player's own, which win where they differ (docs/decisions.md).
 */
export function modSource(
  base: PackData,
  bundled: readonly PackData[],
  served: () => Promise<PackData[]>,
  addons: readonly PackData[] = [],
  installed: () => Promise<PackData[]> = async () => [],
): Pick<PackSource, 'load' | 'mods'> {
  const catalog = async () =>
    catalogOf(
      [
        ['bundled', bundled],
        ['installed', await installed()],
        ['dev', await served()],
      ],
      [base.manifest.id],
    );
  return {
    async load(mods) {
      if (!mods.length) return [base, ...addons];
      const all = await catalog();
      const on = mods.map((id) => all.get(id) ?? fail(`mod ${id} is not available`));
      return [base, ...addons, ...[...on.filter((m) => m.source === 'bundled'), ...on.filter((m) => m.source !== 'bundled')].map((m) => m.pack)];
    },
    mods: async () => [...(await catalog()).values()].map(({ pack, source }) => info(pack, source, [base, ...addons])),
  };
}

/**
 * The installed mods (mods-db.ts) for one source, kept in memory (read once at the start, then changed with each
 * install and removal) and checked against `packs()` (the base game and its add-ons) and the `bundled` mods' ids.
 */
export async function installedMods(packs: () => Promise<readonly PackData[]>, bundled: readonly string[], db?: Connection) {
  const store = db ?? (await connect(openModsDb));
  const mods = new Map((await store.use(listInstalled)).map((m) => [m.id, m.pack]));
  const installs: ModInstalls = {
    async check(files) {
      const mod = checkMod(files, { packs: await packs(), engine: ENGINE_VERSION, bundled });
      await decodePictures(mod.pictures);
      return mod;
    },
    async put({ pack, assets }) {
      await store.use((d) => putInstalled(d, pack, assets));
      const was = mods.get(pack.manifest.id)?.manifest.version ?? null;
      mods.set(pack.manifest.id, pack);
      return was;
    },
    read: (id) => store.use((d) => readInstalled(d, id)),
    async remove(id) {
      await store.use((d) => deleteInstalled(d, id));
      mods.delete(id);
    },
  };
  return {
    installs,
    list: async () => [...mods.values()],
    /** One of an installed mod's files, or undefined when `pack` is not an installed mod (a missing file throws). */
    async file(pack: string, path: string): Promise<Blob | undefined> {
      if (!mods.has(pack)) return undefined;
      const b = await store.use((d) => readInstalledFile(d, pack, path));
      if (!b) throw new Error(`installed mod ${pack} has no file ${path}`);
      return b;
    },
  };
}

/** A bundled mod's file (bundled-mods.ts), fetched from the build (asked twice when the connection drops); undefined when the ref names none. */
export async function bundledAsset(ref: AssetRef, assets: ReadonlyMap<AssetRef, string> = BUNDLED_ASSETS): Promise<Blob | undefined> {
  const url = assets.get(ref);
  return url === undefined ? undefined : (await fetchOk(url, retried(fetch))).blob();
}

function splitRef(ref: AssetRef): { pack: string; path: string } {
  const i = ref.indexOf(':');
  if (i < 1) throw new Error(`bad asset ref ${ref}`);
  return { pack: ref.slice(0, i), path: ref.slice(i + 1) };
}

const devAsset = async (pack: string, path: string): Promise<Blob> =>
  (await fetchOk(`${DEV}/assets/${pack}/${path.split('/').map(encodeURIComponent).join('/')}`)).blob();

/**
 * Packs named in the URL, served by the dev server. Base packs are fixed; mods among them start enabled. The mods
 * installed on this device for those bases are offered too (a served mod wins on the same id).
 */
export async function devSource(ids: readonly string[]): Promise<PackSource> {
  if (!ids.length) throw new Error('?packs= needs at least one pack id');
  const named = await devPacks(ids);
  const bases = named.filter((p) => p.manifest.base === undefined).map((p) => p.manifest.id);
  const initialMods = named.filter((p) => p.manifest.base !== undefined && ids.includes(p.manifest.id)).map((p) => p.manifest.id);
  const installed = await installedMods(async () => devPacks(bases), []);
  const catalog = async () => {
    const served = await devPacks();
    return {
      all: catalogOf(
        [
          ['installed', await installed.list()],
          ['dev', served],
        ],
        bases,
      ),
      /** The base games and add-ons the dev server serves. */
      games: served.filter((p) => p.manifest.base === undefined),
    };
  };
  return {
    label: `dev packs ${ids.join(', ')}`,
    scope: null,
    initialMods,
    async load(mods) {
      const { all } = await catalog();
      const from = (id: string) => all.get(id) ?? fail(`mod ${id} is not available`);
      const served = await devPacks([...bases, ...mods.filter((id) => from(id).source === 'dev')]);
      // The mods in the order the player has them in, whoever serves them.
      const mod = (id: string) => (from(id).source === 'installed' ? from(id).pack : served.find((p) => p.manifest.id === id)!);
      return [...served.filter((p) => !mods.includes(p.manifest.id)), ...mods.map(mod)];
    },
    async mods() {
      const { all, games } = await catalog();
      return [...all.values()].map(({ pack, source }) => info(pack, source, games));
    },
    installs: installed.installs,
    assets: {
      async get(ref) {
        const { pack, path } = splitRef(ref);
        return (await installed.file(pack, path)) ?? devAsset(pack, path);
      },
    },
  };
}

/**
 * The imported base pack in IndexedDB, the imported add-on (the HGSS asset pack, `addonKey`) when there
 * is one, plus the bundled mods for that base, the installed ones and those of a running dev server.
 */
export async function importedSource(db: Connection, key: string, addonKey: string | null = null, scope: GameScope = null): Promise<PackSource> {
  const read = async (k: string) => {
    const blob = await db.use((d) => readFile(d, k, PACK_DATA_PATH));
    if (!blob) throw new ImportIncompleteError('no pack data');
    return JSON.parse(await blob.text()) as PackData;
  };
  const base = await read(key);
  const addon = addonKey ? await read(addonKey) : null;
  // Each imported pack's assets come from its own import.
  const stored = new Map<string, string>([[base.manifest.id, key], ...(addon ? [[addon.manifest.id, addonKey!] as [string, string]] : [])]);
  const readAsset = batchedReader(db);
  const installed = await installedMods(
    async () => [base, ...(addon ? [addon] : [])],
    BUNDLED_MODS.map((m) => m.manifest.id),
  );
  const mods = modSource(base, BUNDLED_MODS, devPacksIfServed, addon ? [addon] : [], installed.list);
  return {
    label: `imported pack ${key}${addonKey ? ` with ${addonKey}` : ''}`,
    scope,
    imported: { pack: base, key },
    initialMods: rememberedMods((await mods.mods()).map((m) => m.id), storedMods(scope)),
    remember: (list) => storeMods(list, scope),
    ...mods,
    installs: installed.installs,
    assets: {
      async get(ref) {
        const { pack, path } = splitRef(ref);
        const from = stored.get(pack);
        if (!from) return (await installed.file(pack, path)) ?? (await bundledAsset(ref)) ?? devAsset(pack, path);
        const b = await readAsset(from, path);
        if (!b) throw new ImportIncompleteError(`missing ${path} of pack ${pack}`);
        return b;
      },
      stored: Object.fromEntries([...stored].map(([pack, key]) => [pack, storedFiles(key)])),
    },
  };
}

/** The files a pack folder holds the pack in (core readPackFolder); the others are its assets. */
const PACK_FILES = ['pack.json', 'data.json', 'patches.json', 'remove.json', 'scripts.ir'];

/**
 * The demo: a base pack served as a static pack folder of the build under `root` (`/demo/<hash>/`, tools/demo-pack.ts),
 * plus the bundled mods for that base (none yet), the installed ones and those of a running dev server. Its saves and
 * game settings are its own (`scope`: its pack id). A file list the server does not have means a newer build replaced
 * this one (a tab or service worker of the old build): the start restarts once into that build (stale-build.ts).
 */
export async function staticSource(root: string, request: typeof fetch = fetch, db?: Connection): Promise<PackSource> {
  const get = retried(request);
  const file = async (path: string) => {
    const r = await get(`${root}${path.split('/').map(encodeURIComponent).join('/')}`);
    if (!r.ok) throw new Error(`the demo has no file ${path} (${r.status})`);
    return r;
  };
  const list = await get(`${root}files.json`);
  if (list.status === 404) throw new StaleBuildError(`GET ${root}files.json: 404 (the demo of another build)`);
  if (!list.ok) throw new Error(`GET ${root}files.json: ${list.status} ${await list.text()}`);
  // A host's SPA fallback answers a missing folder with index.html: the same stale build as a 404.
  let listed: { files?: unknown };
  try {
    listed = (await list.json()) as { files?: unknown };
  } catch {
    throw new StaleBuildError(`GET ${root}files.json: not the demo of this build`);
  }
  if (!Array.isArray(listed.files)) throw new StaleBuildError(`GET ${root}files.json: not the demo of this build`);
  const { files } = listed as { files: string[] };
  const texts = new Map(await Promise.all(PACK_FILES.filter((f) => files.includes(f)).map(async (f) => [f, await (await file(f)).text()] as const)));
  const base = readPackFolder((p) => texts.get(p), `the demo (${root})`);
  const id = base.manifest.id;
  if (base.manifest.base !== undefined) throw new Error(`the demo (${root}): ${id} is a mod (its base is ${base.manifest.base}), not a base pack`);
  const installed = await installedMods(async () => [base], BUNDLED_MODS.map((m) => m.manifest.id), db);
  const mods = modSource(base, BUNDLED_MODS, () => devPacksIfServed(request), [], installed.list);
  return {
    label: `demo pack ${id}`,
    scope: id,
    initialMods: rememberedMods((await mods.mods()).map((m) => m.id), storedMods(id)),
    remember: (list) => storeMods(list, id),
    ...mods,
    installs: installed.installs,
    assets: {
      async get(ref) {
        const { pack, path } = splitRef(ref);
        if (pack === id) return (await file(path)).blob();
        return (await installed.file(pack, path)) ?? (await bundledAsset(ref)) ?? devAsset(pack, path);
      },
    },
  };
}

function fail(message: string): never {
  throw new Error(message);
}
