/**
 * A Web Lock for as long as an import writes, in whatever tab: its files have no meta row until it is done, so the removal
 * of what a killed import left (store.ts `removeOrphans`) must not run meanwhile. The browser frees it when the page goes.
 */
const LOCK = 'opensinnoh:import';

/** Runs an import. */
export const whileImporting = async <T>(run: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request(LOCK, { mode: 'shared' }, run) : run());

/** Runs `run` when no import does; not at all when one does, or when the browser has no locks to tell by. */
export async function unlessImporting(run: () => Promise<void>): Promise<void> {
  await navigator.locks?.request(LOCK, { ifAvailable: true }, (lock) => (lock ? run() : undefined));
}
