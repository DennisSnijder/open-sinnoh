/**
 * An installed mod was checked against the game of its day (mod-install.ts). After an update (a new app or a new import)
 * the ones that are on are checked again, once: what they name that this game no longer has is said, and they stay on.
 */
import { loadGamePacks, type GamePacks } from '@opensinnoh/game';
import { scriptProblems } from '@opensinnoh/vm';
import { modRefErrors } from './mod-install.ts';
import type { PackSource } from './pack-source.ts';
import { S } from './strings/index.ts';

/** This device's stamp of the last check: the versions and the mods it was for. */
export const CHECKED_KEY = 'lantern-nds:mods-checked'; // a new key with the stored names' pre-rename prefix

/** What the notice says of the installed mods among `mods` (which all load) that do not fit this game any more, or ''. */
export async function modsThatMayFail(source: Pick<PackSource, 'load' | 'mods'>, mods: readonly string[]): Promise<string> {
  const installed = new Map((await source.mods()).filter((m) => m.source === 'installed').map((m) => [m.id, m.name]));
  const said: string[] = [];
  let below: GamePacks = loadGamePacks(await source.load([]));
  for (const [i, id] of mods.entries()) {
    const packs = await source.load(mods.slice(0, i + 1));
    const loaded = loadGamePacks(packs);
    const name = installed.get(id);
    if (name !== undefined) {
      const scripts = scriptProblems(packs.find((p) => p.manifest.id === id)!.scripts.labels).filter((p) => p.severity === 'error').map((p) => `${p.location}: ${p.message}`);
      const wrong = [...modRefErrors(below, loaded), ...scripts];
      if (wrong.length) said.push(S.mods.mayFail(name, wrong.slice(0, 3).join('; ')));
    }
    below = loaded;
  }
  return said.join(' ');
}
