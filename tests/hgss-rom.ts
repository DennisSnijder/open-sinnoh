/**
 * The HeartGold and SoulSilver imports, shared by their ROM tests (OPENSINNOH_HGSS_ROM), as tests/rom.ts shares Platinum's: made once
 * per run by the global setups, kept in the gitignored `.opensinnoh-cache/tests-hgss/`, keyed by the ROM's SHA-1,
 * `HEARTGOLD_VERSION` and a hash of the importer's sources (the same sources as tests/rom.ts).
 *
 * - `hgssSlice()`: the HeartGold game's `{ slice: true }` import (New Bark's models), what the headless game needs; US only.
 * - `hgssCacheDir()`: where it is; the browser specs read its `full.v8`, the full import as the app's import worker writes it.
 * - The `hgss` add-on beside Platinum (importer `importHgssAddon`; tests/johto-rom.ts reads it): its `{ slice: true }`
 *   import (J1's models) and, for the browser specs, its full import.
 *
 * Tests of the importer itself call `importHeartGold` directly.
 */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { shared } from './soak.ts';
import type { PackData } from '@opensinnoh/core';
import { importHeartGold, importHgssAddon, platinumSpeciesOf, type HeartGoldImportReport } from '@opensinnoh/importer';
import { ADDON_VERSION, HEARTGOLD_VERSION } from '../packages/app/src/importer.ts';
import { PACK_DATA_PATH } from '../packages/app/src/store.ts';

/** The player's HeartGold or SoulSilver, for the add-on. */
const HGSS_ROM = process.env.OPENSINNOH_HGSS_ROM;
/** The same when it is also the HeartGold game (US): the tests of that game skip with another version or language. */
export const HEARTGOLD_ROM = HGSS_ROM && gameCode(HGSS_ROM) === 'IPKE' ? HGSS_ROM : undefined;

function gameCode(path: string): string {
  const [file, code] = [openSync(path, 'r'), Buffer.alloc(4)];
  readSync(file, code, 0, 4, 0x0c);
  closeSync(file);
  return code.toString('latin1');
}

const REPO = join(import.meta.dirname, '..');
const ROOT = join(REPO, '.opensinnoh-cache/tests-hgss');
const ENV = 'OPENSINNOH_TEST_HGSS_CACHE';
const SOURCES = ['importer', 'nds', 'g3d', 'text', 'vm', 'core', 'contracts', 'audio'].flatMap((p) => [`packages/${p}/src`, `packages/${p}/data`]);
const OWN_SOURCES = ['packages/app/src/importer.ts', 'packages/game/src/own-records.ts', 'packages/game/src/own-objectives.ts'];

interface Key {
  romSha1: string;
  importerVersion: string;
  sources: string;
}

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => !/\.test\.ts$/.test(f) && statSync(join(dir, f)).isFile())
    .sort()
    .map((f) => join(dir, f));
}

function currentKey(rom: Uint8Array): Key {
  const sources = createHash('sha1');
  for (const file of [...SOURCES.flatMap((d) => sourceFiles(join(REPO, d))), ...OWN_SOURCES.map((f) => join(REPO, f))]) sources.update(file.slice(REPO.length)).update('\0').update(readFileSync(file)).update('\0');
  return { romSha1: createHash('sha1').update(rom).digest('hex'), importerVersion: `${HEARTGOLD_VERSION}+${ADDON_VERSION}`, sources: sources.digest('hex').slice(0, 16) };
}

const dirOf = (key: Key) => join(ROOT, `${key.romSha1.slice(0, 12)}-${key.importerVersion}-${key.sources}`);

function writeAtomic(path: string, data: Uint8Array): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

/** Makes sure the HeartGold cache exists (importing on a miss) and points the test workers at it; `full` also the app's files. */
export async function prepareHgssCache(options: { full?: boolean } = {}): Promise<void> {
  if (!HGSS_ROM) return;
  const rom = new Uint8Array(readFileSync(HGSS_ROM));
  const key = currentKey(rom);
  const dir = dirOf(key);
  mkdirSync(dir, { recursive: true });
  const ensure = async (file: string, build: () => Promise<Uint8Array>) => {
    if (existsSync(join(dir, file))) return;
    const t0 = Date.now();
    writeAtomic(join(dir, file), await build());
    console.log(`hgss cache: ${file} imported in ${Date.now() - t0} ms → ${dir}`);
  };
  if (HEARTGOLD_ROM) await ensure('slice.v8', async () => serialize(await importHeartGold(rom, () => {}, { slice: true }).then(({ pack, report }) => ({ pack, report }))));
  await ensure('addon-slice.v8', async () => serialize((await importHgssAddon(rom, platinumSpeciesOf, () => {}, { slice: true })).pack));
  if (options.full) {
    await ensure('addon-full.v8', async () => {
      const { pack, assets } = await importHgssAddon(rom, platinumSpeciesOf, () => {});
      return serialize([[PACK_DATA_PATH, new TextEncoder().encode(JSON.stringify(pack))], ...assets]);
    });
    if (HEARTGOLD_ROM) await ensure('full.v8', async () => {
      const { pack, assets } = await importHeartGold(rom, () => {}, {});
      return serialize([[PACK_DATA_PATH, new TextEncoder().encode(JSON.stringify(pack))], ...assets]);
    });
  }
  writeAtomic(join(dir, 'key.json'), new TextEncoder().encode(JSON.stringify(key)));
  for (const other of readdirSync(ROOT)) if (join(ROOT, other) !== dir) rmSync(join(ROOT, other), { recursive: true, force: true });
  process.env[ENV] = dir;
}

export function load<T>(file: string): T {
  const dir = process.env[ENV];
  if (!dir) throw new Error(`${ENV} is not set: HeartGold ROM tests need the global setup (prepareHgssCache)`);
  const path = join(dir, file);
  if (!existsSync(path)) throw new Error(`HeartGold test cache has no ${file}: the global setup did not prepare it (or another run pruned it)`);
  return deserialize(readFileSync(path)) as T;
}

/** An import a test makes itself, kept beside the shared one: made again only when the importer or the ROM changes. */
export async function keptHgssImport<T>(name: string, make: () => Promise<T>): Promise<T> {
  const path = join(process.env[ENV]!, `${name}.v8`);
  if (!existsSync(path)) writeAtomic(path, serialize(await make()));
  return load<T>(`${name}.v8`);
}

/** The prepared cache directory (served to the browser specs: tests/browser/seed.ts). */
export const hgssCacheDir = (): string => {
  const dir = process.env[ENV];
  if (!dir) throw new Error(`${ENV} is not set: HeartGold ROM tests need the global setup (prepareHgssCache)`);
  return dir;
};

/** The HeartGold import the tests read, by ROM and importer versions. */
export const hgssImport = (): string => {
  const { romSha1, importerVersion } = JSON.parse(readFileSync(join(process.env[ENV]!, 'key.json'), 'utf8')) as Key;
  return `${romSha1.slice(0, 12)}-${importerVersion}`;
};
/** The ROM's SHA-1, as the cache key has it. */
export const hgssSha1 = (): string => (JSON.parse(readFileSync(join(process.env[ENV]!, 'key.json'), 'utf8')) as Key).romSha1;

/** `importHeartGold(rom, …, { slice: true })`'s pack and report, shared by the worker's test files. */
export const hgssSlice = shared((): { pack: PackData; report: HeartGoldImportReport } => load('slice.v8'));
