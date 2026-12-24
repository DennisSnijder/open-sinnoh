/**
 * The `hgss` add-on with Johto's content (docs/research/johto-expansion.md §4), shared by the Johto ROM tests: imported
 * once per run beside the HeartGold base's cache (tests/hgss-rom.ts, keyed by the HGSS ROM's SHA-1, both importer
 * versions and the importer's sources). Johto's tests need both ROMs: `OPENSINNOH_NDS_ROM` and `OPENSINNOH_HGSS_ROM`.
 *
 * - `johtoSlice()`: the add-on's `{ slice: true }` import (J1's models), beside `romSlice()`'s Platinum.
 * - `johtoFullFiles()`: its full import as the app's import worker writes it, for the browser specs.
 * - `johtoPack()`: the bundled `johto` expansion (packs/johto).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPackFolder, type PackData } from '@opensinnoh/core';
import { load } from './hgss-rom.ts';
import { shared } from './soak.ts';

/** Both ROMs: Johto's ROM tests skip without either. */
export const JOHTO_ROMS = !!process.env.OPENSINNOH_NDS_ROM && !!process.env.OPENSINNOH_HGSS_ROM;

/** The add-on's slice import, shared by the worker's test files. */
export const johtoSlice = shared((): PackData => load('addon-slice.v8'));

/** The add-on's full import as the app stores it: [path, bytes] for the PackData JSON and every asset. */
export function johtoFullFiles(): [string, Uint8Array][] {
  return load('addon-full.v8');
}

/** The bundled `johto` expansion pack, read from packs/johto. */
export const johtoPack = shared((): PackData => {
  const dir = join(import.meta.dirname, '../packs/johto');
  return readPackFolder((p) => (existsSync(join(dir, p)) ? readFileSync(join(dir, p), 'utf8') : undefined), 'packs/johto');
});
