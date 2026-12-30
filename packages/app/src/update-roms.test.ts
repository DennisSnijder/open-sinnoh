import { describe, expect, it } from 'vitest';
import { VERSIONS } from './import-kind.ts';
import { announce, type Upgrade } from './import-upgrades.ts';
import type { KeptRom } from './kept-rom.ts';
import type { ImportMeta } from './store.ts';
import { needsOf } from './update-roms.ts';

const meta = (importerVersion: string, extra: Partial<ImportMeta> = {}): ImportMeta => ({ key: 'k', romSha1: 's', romName: 'Test ROM', importerVersion, files: 1, bytes: 1, importedAt: 'now', ...extra });
const platinum = meta(VERSIONS.platinum);
const addon = meta(VERSIONS.addon, { addon: 'hgss-followers', romSha1: 'h' });
const kept: KeptRom = { game: 'platinum', sha1: 's', bytes: 1 };
const keptHeartGold: KeptRom = { game: 'heartgold', sha1: 'h', bytes: 1 };

const romsAgain = (...[imports, next]: [ImportMeta[], typeof VERSIONS]) => needsOf(imports, next, []).roms;

describe('the ROMs an update needs again', () => {
  it('names the stored games whose importer changes in the new version, and no other', () => {
    expect(romsAgain([platinum, addon], VERSIONS)).toEqual([]);
    expect(romsAgain([platinum, addon], { ...VERSIONS, platinum: 'platinum-next' })).toEqual(['Pokémon Platinum']);
    expect(romsAgain([platinum, addon], { platinum: 'platinum-next', heartgold: 'heartgold-next', addon: 'hgss-next' })).toEqual(['Pokémon Platinum', 'Pokémon HeartGold or SoulSilver']);
    expect(romsAgain([], { ...VERSIONS, platinum: 'platinum-next' })).toEqual([]);
  });

  it('says nothing of an import this version cannot play either', () => {
    expect(romsAgain([meta('platinum-old')], { ...VERSIONS, platinum: 'platinum-next' })).toEqual([]);
  });

  it('are not those that are kept: they are converted', () => {
    const next = { ...VERSIONS, platinum: 'platinum-next' };
    expect(needsOf([platinum, addon], next, [kept])).toEqual({ roms: [], converts: true });
    const both = { ...next, addon: 'hgss-next' };
    expect(needsOf([platinum, addon], both, [kept])).toEqual({ roms: ['Pokémon HeartGold or SoulSilver'], converts: true });
    expect(needsOf([platinum, addon], both, [kept, keptHeartGold])).toEqual({ roms: [], converts: true });
    expect(needsOf([platinum, addon], { ...VERSIONS, addon: 'hgss-next' }, [keptHeartGold])).toEqual({ roms: [], converts: true });
    // The ROM the player must have is what counts; HeartGold's conversion is not said beside it.
    expect(needsOf([platinum, addon], both, [keptHeartGold])).toEqual({ roms: ['Pokémon Platinum'], converts: false });
    // The HeartGold game (a preview) has no kept ROM.
    expect(needsOf([meta(VERSIONS.heartgold, { base: 'heartgold', romSha1: 'h' })], { ...VERSIONS, heartgold: 'heartgold-next' }, [keptHeartGold]).roms).toEqual(['Pokémon HeartGold or SoulSilver']);
    expect(needsOf([platinum, addon], VERSIONS, [kept])).toEqual({ roms: [], converts: false });
    // Another language's ROM is not this game's.
    expect(needsOf([platinum], next, [{ ...kept, sha1: 'other' }])).toEqual({ roms: ['Pokémon Platinum'], converts: false });
  });

  it('says nothing of an import the new version upgrades, unless a step needs a ROM that is not kept', () => {
    const next = (steps: Upgrade[]) => announce({ platinum: 'platinum-next', heartgold: VERSIONS.heartgold, addon: 'hgss-next' }, steps);
    const step = (rom: boolean) => ({ from: VERSIONS.platinum, to: 'platinum-next', rom });
    expect(needsOf([platinum], next([step(false)]), [])).toEqual({ roms: [], converts: false });
    expect(needsOf([platinum, addon], next([step(false)]), [])).toEqual({ roms: ['Pokémon HeartGold or SoulSilver'], converts: false });
    expect(needsOf([platinum], next([step(true)]), [kept])).toEqual({ roms: [], converts: false });
    expect(needsOf([platinum], next([step(true)]), [])).toEqual({ roms: ['Pokémon Platinum'], converts: false });
    expect(needsOf([platinum], next([]), [kept])).toEqual({ roms: [], converts: true });
    expect(needsOf([platinum, addon], announce(VERSIONS, []), [])).toEqual({ roms: [], converts: false });
  });
});
