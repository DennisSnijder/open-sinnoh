/**
 * What each upgrade of a stored import does (the list: import-upgrades.ts), by the version it starts from. Only the import
 * worker loads this, so a step may use the importer's own readers.
 *
 * A step must leave exactly what the new importer writes, byte for byte, the order of records and of their fields included:
 * tests/integration/import-upgrades.rom.test.ts compares the two on the real ROM. It stays as it was released: a later
 * change of the importer is a step of its own.
 */
import type { PackData } from '@opensinnoh/core';
import type { HashedRom } from '@opensinnoh/nds';
import type { UPGRADES } from './import-upgrades.ts';

/** The stored import as a step sees it. Nothing is written before every step is through. */
export interface StoredImport {
  /** Its records, to be changed in place. */
  pack: PackData;
  /** An asset, as it is after the steps so far; throws when there is none. */
  read(path: string): Promise<Uint8Array>;
  /** Adds an asset or replaces it. All that the steps put is held in memory and written at once: some megabytes, not a new set of pictures. */
  put(path: string, bytes: Uint8Array): void;
  remove(path: string): void;
}

/** `rom`: for the steps whose entry says that they read it. */
export type Step = (stored: StoredImport, rom: HashedRom | null) => void | Promise<void>;

export const STEPS: Record<(typeof UPGRADES)[number]['from'], Step> = {
  /** OpenSinnoh's own words and objectives come from the app (game own-records.ts), and the default names from the game's texts: "Lucius" and "Lutz" in German. */
  'platinum-124'({ pack: { registries } }) {
    const texts = registries.texts!.filter((t) => !/^platinum:(Lantern|OpenSinnoh)_/.test(t.id));
    const text = (id: string) => texts.find((t) => t.id === id)!.text as string;
    const newGame = registries.newGame![0]!;
    newGame.names = { player: text('platinum:pl_msg_00000553_00000'), rival: text('platinum:RowanIntro_Text_RivalChoiceBarry') };
    delete newGame.objectives;
    registries.texts = texts;
  },
};
