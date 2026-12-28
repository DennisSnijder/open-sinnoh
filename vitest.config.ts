import { availableParallelism } from 'node:os';
import { configDefaults, defineConfig } from 'vitest/config';
// `vitest run --mode soak` (pnpm test:soak): the ROM tests on more seeds, and the *.soak.test.ts files (tests/soak.ts).
// `vitest run --mode rom` (pnpm test:rom): only the files that read a ROM, for the full gate, where `pnpm check` runs the rest.
const TESTS = ['packages/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tools/*.test.ts'];
// `vitest run --mode old-saves` (pnpm test:old-saves): the saves every release wrote (tests/old-saves.ts), minutes the first time.
const OLD_SAVES = 'tests/integration/**/*.old-saves.test.ts';
const ROM_TESTS = ['packages/**/*rom.test.ts', 'packages/nds/src/blz.test.ts', 'tests/integration/**/*rom.test.ts'];

export default defineConfig(({ mode }) => {
  if (mode === 'rom' && !process.env.OPENSINNOH_NDS_ROM && !process.env.OPENSINNOH_HGSS_ROM) throw new Error('pnpm test:rom needs OPENSINNOH_NDS_ROM');
  if (mode === 'old-saves' && !process.env.OPENSINNOH_NDS_ROM) throw new Error('pnpm test:old-saves needs OPENSINNOH_NDS_ROM');
  return {
    // Skipped ROM files have duration zero: unit runs must not erase the ROM scheduler's timings.
    cacheDir: `.opensinnoh-cache/vitest/${process.env.OPENSINNOH_NDS_ROM ? 'platinum' : 'unit'}${process.env.OPENSINNOH_HGSS_ROM ? '-hgss' : ''}${mode === 'soak' ? '-soak' : ''}`,
    test: {
      // With OPENSINNOH_NDS_ROM: one slice import per run, cached on disk across runs (tests/rom.ts).
      globalSetup: ['tests/setup-rom.ts'],
      // Six-CPU probes preferred six reused forks; cap that measured budget on larger hosts.
      pool: 'forks',
      maxWorkers: Math.min(6, availableParallelism()),
      ...(process.env.OPENSINNOH_TIMING_DIR ? { reporters: ['default', './tools/timing-vitest.ts'] } : {}),
      // A hook that imports the ROM anew takes most of a minute on a quiet machine.
      hookTimeout: 180_000,
      // Workers are reused across files (saves a worker start and the module graph per file): a test file
      // must not rely on fresh module state or leave globals behind (storage.test.ts's fake-indexeddb is benign).
      isolate: false,
      // ROM tests decode whole archives in one test (all species sprites, every build model): 5 s is too tight.
      // Heavily contended local runs can raise the deadline without changing the normal gate.
      testTimeout: Number(process.env.OPENSINNOH_TEST_TIMEOUT_MS ?? (process.env.OPENSINNOH_NDS_ROM ? 60_000 : 5_000)),
      // `pnpm test:changed`: tests read these with `readFileSync`, which no import shows.
      forceRerunTriggers: [...configDefaults.forceRerunTriggers, '**/packs/**', '**/tests/rom-replays/**'],
      allowOnly: false,
      include: mode === 'rom' ? ROM_TESTS : mode === 'old-saves' ? [OLD_SAVES] : TESTS,
      exclude: ['reference-projects/**', '**/node_modules/**', ...(mode === 'soak' ? [] : ['**/*.soak.test.ts']), ...(mode === 'old-saves' ? [] : [OLD_SAVES])],
      env: mode === 'soak' ? { OPENSINNOH_SOAK: '1' } : {},
    },
  };
});
