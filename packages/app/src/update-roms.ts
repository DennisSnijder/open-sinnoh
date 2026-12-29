/**
 * What the waiting version of OpenSinnoh does with the imports stored on this device when its importer changed. One that it
 * has upgrade steps for (import-upgrades.ts) costs the player nothing, and nothing is said. Else it converts it again by
 * itself from the kept ROM (kept-rom.ts), and asks for a ROM that is not kept once more. That is said before the restart (the update toast, Options › Data), as the ROM file can be on another device. The waiting
 * service worker knows its build's importer versions (public/sw.js).
 */
import { kindOf, outdated, type ImporterVersions, type ImportKind } from './import-kind.ts';
import type { Announced } from './import-upgrades.ts';
import { findKeptRoms, type KeptRom } from './kept-rom.ts';
import { listImports, openDb, type ImportMeta } from './store.ts';
import { S } from './strings/index.ts';

export interface UpdateNeeds {
  /** The games whose ROM the player must have ready. */
  roms: readonly string[];
  /** The game is converted again from the kept ROMs: Platinum, or HeartGold alone (not said beside a ROM the player must have). */
  converts: boolean;
}

/** What a waiting build says (`announce`); one from before it had upgrade steps, put back, only its versions. */
type Next = ImporterVersions | Announced<ImportKind>;

/** What an update to the build `next` needs. What this version cannot play either is not the update's doing. */
export function needsOf(imports: readonly ImportMeta[], next: Next, kept: readonly KeptRom[]): UpdateNeeds {
  // HeartGold's is kept for Johto (the add-on), not for the HeartGold game.
  const isKept = (m: ImportMeta) => kindOf(m) !== 'heartgold' && kept.some((k) => k.sha1 === m.romSha1);
  const plays = (m: ImportMeta): boolean => {
    if (!('plays' in next)) return m.importerVersion === next[kindOf(m)];
    const needsRom = next.plays[m.importerVersion];
    return needsRom === false || (needsRom === true && isKept(m));
  };
  const changed = imports.filter((m) => !outdated(m) && !plays(m));
  const asked = changed.filter((m) => !isKept(m));
  const platinum = asked.some((m) => kindOf(m) === 'platinum');
  return { roms: [...(platinum ? [S.rom.platinum] : []), ...(asked.some((m) => kindOf(m) !== 'platinum') ? [S.rom.heartgold] : [])], converts: !platinum && changed.length > asked.length };
}

/** What the waiting worker says; null when it does not say (a build from before it could, put back). */
function versionsOf(worker: ServiceWorker): Promise<Next | null> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e: MessageEvent<Next>) => resolve(e.data);
    worker.postMessage('importers', [port2]);
    setTimeout(() => resolve(null), 3000);
  });
}

let needs: UpdateNeeds = { roms: [], converts: false };

/** What the waiting version needs (nothing until `findUpdateNeeds` has looked). */
export const updateNeeds = (): UpdateNeeds => needs;

/** Looks up what `updateNeeds` answers for the waiting version `worker`. */
export async function findUpdateNeeds(worker: ServiceWorker): Promise<void> {
  const next = await versionsOf(worker);
  if (!next) return;
  const db = await openDb();
  try {
    needs = needsOf(await listImports(db), next, await findKeptRoms());
  } finally {
    db.close();
  }
}
