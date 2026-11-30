/**
 * Numbers belong to a namespace (docs/research/johto-expansion.md decision 2), with both ROMs (OPENSINNOH_NDS_ROM and
 * OPENSINNOH_HGSS_ROM): the HGSS add-on's follower sprites are numbered 297–862, and Platinum numbers many of its own
 * sprites there. Platinum's lookups by number get Platinum's sprites, whichever pack's records come first.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { bySource, nsOf, type Id, type PackData } from '@opensinnoh/core';
import { checkNumbers, gameOf, type Registries, type Sprite } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { importHgssFollowers, platinumSpeciesOf } from '@opensinnoh/importer';
import { romSlice } from '../rom.ts';

const HGSS = process.env.OPENSINNOH_HGSS_ROM;

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM || !HGSS)('numbers per namespace with Platinum and the HGSS add-on (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  let hgss: PackData;
  beforeAll(async () => {
    hgss = (await importHgssFollowers(new Uint8Array(readFileSync(HGSS!)), platinumSpeciesOf)).pack;
  }, 300_000);

  it("both load together; every Platinum sprite number the add-on also uses names Platinum's sprite, in either order", () => {
    const { registries } = loadGamePacks([romSlice().pack, hgss]);
    const sprites = registries.sprites;
    const own = (ns: string) => [...sprites.values()].filter((s) => nsOf(s.id) === ns && s.sourceIndex !== undefined);
    const hgssNumbers = new Set(own('hgss').map((s) => s.sourceIndex));
    const shared = own('platinum').filter((s) => hgssNumbers.has(s.sourceIndex));
    // The overlap the plan measured (194 Platinum sprite numbers at 297 or above in the full import; the slice has fewer).
    expect(shared.length).toBeGreaterThan(10);
    // The add-on's records first (a map in that order), then Platinum's: the lookups do not change.
    const addonFirst = new Map<Id, Sprite>([...sprites].sort(([a], [b]) => Number(nsOf(b) === 'hgss') - Number(nsOf(a) === 'hgss')));
    expect(nsOf([...addonFirst.keys()][0]!)).toBe('hgss');
    for (const map of [sprites, addonFirst]) {
      checkNumbers({ ...registries, sprites: map } as Registries);
      for (const s of shared) {
        expect(bySource(map, s.sourceIndex!, 'platinum')?.id).toBe(s.id);
        expect(nsOf(bySource(map, s.sourceIndex!, 'hgss')!.id)).toBe('hgss');
      }
    }
    // A Platinum zone's sprite vars are Platinum's numbers.
    expect(gameOf(registries, 'platinum:MAP_HEADER_TWINLEAF_TOWN' as Id).ns).toBe('platinum');
  });
});
