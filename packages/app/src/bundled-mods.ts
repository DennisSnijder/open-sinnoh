/**
 * Original mod packs bundled into the app build. They hold no ROM content (their records patch and
 * override the player's imported base pack), so they ship with the app. The Mods menu offers those
 * whose base is loaded: `platinum-demo`, the `aurora-isle` and `fogbound-valley` expansions and the `johto` expansion (listed once the `hgss`
 * add-on is imported: pack-source.ts `ADDON_EXPANSIONS`) when the imported `platinum` base runs.
 * To bundle another original mod, add its folder to the globs below. Its asset files (PNG, glTF and its buffers; Pokétch
 * apps' built `.js` modules, below) are
 * built as files of the app and fetched by URL (pack-source.ts `bundledAsset`); its folder name must be its pack id.
 */
import { readPackFolder, type PackData } from '@opensinnoh/core';
import type { AssetRef } from '@opensinnoh/contracts';

/** Groups `/packs/<folder>/<file>` sources by folder and reads each folder as a pack. */
export function packsFromFiles(files: Readonly<Record<string, string>>): PackData[] {
  const folders = new Map<string, Map<string, string>>();
  for (const [path, text] of Object.entries(files)) {
    const m = /^\/?packs\/([^/]+)\/([^/]+)$/.exec(path);
    if (!m) throw new Error(`bundled mod file outside packs/<folder>/: ${path}`);
    if (!folders.has(m[1]!)) folders.set(m[1]!, new Map());
    folders.get(m[1]!)!.set(m[2]!, text);
  }
  return [...folders].sort(([a], [b]) => (a < b ? -1 : 1)).map(([folder, f]) => readPackFolder((p) => f.get(p), `packs/${folder}`));
}

/** The bundled mods' asset files (`/packs/<folder>/<path>` → URL) as AssetRefs (`<pack id>:<path>`) → URL. */
export function assetsFromUrls(urls: Readonly<Record<string, string>>, packs: readonly PackData[]): Map<AssetRef, string> {
  const ids = new Set(packs.map((p) => p.manifest.id));
  return new Map(
    Object.entries(urls).map(([path, url]) => {
      const m = /^\/?packs\/([^/]+)\/(.+)$/.exec(path);
      if (!m || !ids.has(m[1]!)) throw new Error(`bundled mod asset outside a bundled mod's folder (named by its pack id): ${path}`);
      return [`${m[1]}:${m[2]}` as AssetRef, url];
    }),
  );
}

const FILES = import.meta.glob(['/packs/{platinum-demo,fogbound-valley,johto,aurora-isle}/*.json', '/packs/{platinum-demo,fogbound-valley,johto,aurora-isle}/*.ir'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const ASSETS = import.meta.glob(['/packs/{platinum-demo,fogbound-valley,johto,aurora-isle}/**/*.{png,gltf,bin}', '!**/replays/**'], { query: '?url', import: 'default', eager: true }) as Record<string, string>;

/**
 * Pokétch apps' built modules, as text in the bundle (a few kB): a `?url` JavaScript file would be served as a module by
 * the dev server. Served from blob URLs like the other assets.
 */
const CODE = import.meta.glob(['/packs/{platinum-demo,fogbound-valley,johto,aurora-isle}/**/*.js', '!**/replays/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const codeUrls = Object.fromEntries(Object.entries(CODE).map(([path, text]) => [path, URL.createObjectURL(new Blob([text], { type: 'text/javascript' }))]));

export const BUNDLED_MODS: readonly PackData[] = packsFromFiles(FILES);
export const BUNDLED_ASSETS: ReadonlyMap<AssetRef, string> = assetsFromUrls({ ...ASSETS, ...codeUrls }, BUNDLED_MODS);
