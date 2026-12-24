import { describe, expect, it } from 'vitest';
import { VERSIONS } from './import-kind.ts';
import type { ImportMeta } from './store.ts';
import { romsAgain } from './update-roms.ts';

const meta = (importerVersion: string, extra: Partial<ImportMeta> = {}): ImportMeta => ({ key: 'k', romSha1: 's', romName: 'Test ROM', importerVersion, files: 1, bytes: 1, importedAt: 'now', ...extra });
const platinum = meta(VERSIONS.platinum);
const addon = meta(VERSIONS.addon, { addon: 'hgss-followers' });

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
});
