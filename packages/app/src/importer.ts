/** The ROM importer as the import worker runs it (kept apart from boot.ts so the worker does not load the engine). */
import type { PackData } from '@opensinnoh/core';
import type { HashedRom } from '@opensinnoh/nds';
import { HGSS_VERSION, importHeartGold, importHgssAddon, importPlatinum, platinumSpeciesOf } from '@opensinnoh/importer';

export interface ImportProgress {
  stage: string;
  done: number;
  total: number;
}

/** Bump whenever the importer's output changes (records, assets, file layout): cached imports are then redone. */
export const IMPORTER_VERSION = 'platinum-124';

/** The ROM → the base pack's PackData and its assets (pack path → bytes). `save`: importer `ImportOptions.save`. */
export async function runImporter(rom: HashedRom, onProgress: (p: ImportProgress) => void, save?: (assets: Map<string, Uint8Array>) => Promise<void>): Promise<{ pack: PackData; assets: Map<string, Uint8Array> }> {
  const { pack, assets } = await importPlatinum(rom, (stage, done, total) => onProgress({ stage, done, total }), save ? { save } : {});
  return { pack, assets };
}

/**
 * The HeartGold base's importer version (importer `hgss/base.ts`): bump whenever its output changes, as
 * `IMPORTER_VERSION` for Platinum's.
 */
export const HEARTGOLD_VERSION = 'heartgold-13';

/** The HeartGold ROM → the `heartgold` base pack and its assets. */
export async function runHeartGoldImporter(rom: HashedRom, onProgress: (p: ImportProgress) => void): Promise<{ pack: PackData; assets: Map<string, Uint8Array> }> {
  const { pack, assets } = await importHeartGold(rom, (stage, done, total) => onProgress({ stage, done, total }), {});
  return { pack, assets };
}

/** The HeartGold asset pack's version (its own cache key; importer `hgss/followers.ts`). */
export const ADDON_VERSION = HGSS_VERSION;

/** The HGSS ROM → the `hgss` asset pack (an add-on) for a Platinum base, and its assets. */
export async function runAddonImporter(rom: HashedRom, onProgress: (p: ImportProgress) => void): Promise<{ pack: PackData; assets: Map<string, Uint8Array>; romName: string }> {
  const { pack, assets, rom: id } = await importHgssAddon(rom, platinumSpeciesOf, (stage, done, total) => onProgress({ stage, done, total }));
  return { pack, assets, romName: id.name };
}
