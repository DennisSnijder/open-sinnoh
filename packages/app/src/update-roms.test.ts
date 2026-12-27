import { describe, expect, it } from 'vitest';
import { VERSIONS } from './import-kind.ts';
import type { ImportMeta } from './store.ts';
import { needsOf } from './update-roms.ts';

const meta = (importerVersion: string, extra: Partial<ImportMeta> = {}): ImportMeta => ({ key: 'k', romSha1: 's', romName: 'Test ROM', importerVersion, files: 1, bytes: 1, importedAt: 'now', ...extra });
const platinum = meta(VERSIONS.platinum);
const addon = meta(VERSIONS.addon, { addon: 'hgss-followers' });

const romsAgain = (...[imports, next]: [ImportMeta[], typeof VERSIONS]) => needsOf(imports, next, null).roms;

describe('the ROMs an update needs again', () => {
  it('names the stored games whose importer changes in the new version, and no other', () => {
    expect(romsAgain([platinum, addon], VERSIONS)).toEqual([]);
    expect(romsAgain([platinum, addon], { ...VERSIONS, platinum: 'platinum-next' })).toEqual(['Pokémon Platinum']);
    expect(romsAgain([platinum, addon], { platinum: 'platinum-next', heartgold: 'heartgold-next', addon: 'hgss-next' })).toEqual(['Pokémon Platinum', 'Pokémon HeartGold']);
    expect(romsAgain([], { ...VERSIONS, platinum: 'platinum-next' })).toEqual([]);
  });

  it('says nothing of an import this version cannot play either', () => {
    expect(romsAgain([meta('platinum-old')], { ...VERSIONS, platinum: 'platinum-next' })).toEqual([]);
  });

  it('with the kept ROM, Platinum needs none and is converted; HeartGold, which is not kept, still does', () => {
    const next = { ...VERSIONS, platinum: 'platinum-next' };
    const kept = { sha1: 's', bytes: 1 };
    expect(needsOf([platinum, addon], next, kept)).toEqual({ roms: [], converts: true });
    expect(needsOf([platinum, addon], { ...next, addon: 'hgss-next' }, kept)).toEqual({ roms: ['Pokémon HeartGold'], converts: true });
    expect(needsOf([platinum, addon], VERSIONS, kept)).toEqual({ roms: [], converts: false });
    // Another language's ROM is not this game's.
    expect(needsOf([platinum], next, { sha1: 'other', bytes: 1 })).toEqual({ roms: ['Pokémon Platinum'], converts: false });
  });
});
