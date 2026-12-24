/**
 * Which ROMs the waiting version of OpenSinnoh will ask for again: its importer changed, so the import stored on this
 * device is not one it can play. Said before the restart (the update toast, Options › Data), as the ROM file can be on
 * another device. The waiting service worker knows its build's importer versions (public/sw.js).
 */
import { kindOf, outdated, type ImporterVersions } from './import-kind.ts';
import { listImports, openDb, type ImportMeta } from './store.ts';
import { S } from './strings/index.ts';

/** The games to import again after an update to a build with importers `next`. What this version cannot play either is not the update's doing. */
export function romsAgain(imports: readonly ImportMeta[], next: ImporterVersions): string[] {
  const kinds = new Set(imports.filter((m) => !outdated(m) && m.importerVersion !== next[kindOf(m)]).map(kindOf));
  return [...(kinds.has('platinum') ? [S.rom.platinum] : []), ...(kinds.has('heartgold') || kinds.has('addon') ? [S.rom.heartgold] : [])];
}

/** The waiting worker's importer versions; null when it does not say (a build from before it could, put back). */
function versionsOf(worker: ServiceWorker): Promise<ImporterVersions | null> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e: MessageEvent<ImporterVersions>) => resolve(e.data);
    worker.postMessage('importers', [port2]);
    setTimeout(() => resolve(null), 3000);
  });
}

let again: readonly string[] = [];

/** The ROMs the waiting version needs again (none until `findUpdateRoms` has looked). */
export const updateRoms = (): readonly string[] => again;

/** Looks up what `updateRoms` answers for the waiting version `worker`. */
export async function findUpdateRoms(worker: ServiceWorker): Promise<void> {
  const next = await versionsOf(worker);
  if (!next) return;
  const db = await openDb();
  try {
    again = romsAgain(await listImports(db), next);
  } finally {
    db.close();
  }
}
