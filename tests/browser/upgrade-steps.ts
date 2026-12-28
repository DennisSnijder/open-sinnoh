/**
 * Upgrade steps of the browser specs' own, which the browser-test build adds to the app's (vite.browser.config.ts), so that
 * import-upgrades.spec.ts does not depend on which real steps there are. They are for the fixture pack stored as an import.
 */
import { IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import type { Step } from '../../packages/app/src/import-steps.ts';
import type { Upgrade } from '../../packages/app/src/import-upgrades.ts';

/** The oldest version of the chain, and those of one step each: one that throws, and one that reads the ROM. */
export const OLDEST = 'platinum-test-1';
export const THROWS = 'platinum-test-throws';
export const READS_ROM = 'platinum-test-rom';
/** A Web Lock: the first step waits while a page of the spec holds it. */
export const HOLD = 'test:hold-upgrade';

export const TEST_UPGRADES: Upgrade[] = [
  { from: OLDEST, to: 'platinum-test-2', rom: false },
  { from: 'platinum-test-2', to: IMPORTER_VERSION, rom: false },
  { from: THROWS, to: IMPORTER_VERSION, rom: false },
  { from: READS_ROM, to: IMPORTER_VERSION, rom: true },
];

const setText = (pack: Parameters<Step>[0]['pack'], text: string) => void Object.assign(pack.registries.texts!.find((t) => t.id === 'fixture:Lantern_Options_AutoRun')!, { text });

export const TEST_STEPS: Record<string, Step> = {
  async [OLDEST]({ pack, put, remove }) {
    setText(pack, 'STEP 1');
    put('test/new.bin', new Uint8Array(3_000_000).map((_, i) => (i * 7919) >> 3));
    remove('test/gone.bin');
    await navigator.locks.request(HOLD, () => {});
  },
  async 'platinum-test-2'({ pack, read, put }) {
    setText(pack, 'STEP 2');
    put('test/size.bin', new Uint8Array([(await read('test/new.bin')).length & 255]));
  },
  [THROWS]({ pack, put }) {
    setText(pack, 'HALF A STEP');
    put('test/new.bin', new Uint8Array(1));
    throw new Error('a step of the tests that throws');
  },
  [READS_ROM]({ pack, put }, rom) {
    setText(pack, 'FROM THE ROM');
    put('test/rom.bin', rom!.read(0, 16));
  },
};
