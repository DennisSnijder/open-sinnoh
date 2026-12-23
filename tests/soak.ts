/**
 * What the ROM tests repeat, by run. The gate (`pnpm test`, every feature) plays each replay on seed 1. The soak
 * (`pnpm test:soak`, Vitest's `soak` mode: vitest.config.ts) plays it on seeds 1–3 too, for the random streams a feature
 * rarely touches, and adds the `*.soak.test.ts` files. docs/testing.md says when to run which.
 */
export const SOAK = process.env.OPENSINNOH_SOAK === '1';
/** The seeds a replay plays on. */
export const SEEDS: readonly number[] = SOAK ? [1, 2, 3] : [1];
/** The seeds after the first, for tests that do more on seed 1. */
export const MORE_SEEDS = SEEDS.slice(1);

/**
 * One value per worker instead of a fresh copy per call: reading an import and checking its records costs more than most
 * tests that use it. The soak freezes the value, so a test that writes to it fails there instead of changing another's data.
 */
export function shared<T extends object>(make: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= SOAK ? deepFreeze(make()) : make());
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !ArrayBuffer.isView(value) && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
