/** When a stored import is upgraded or converted again from the kept ROM, and that neither goes on without end. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { giveTryBack, heartGoldReady, heartGoldToConvert, heartGoldTold, heartGoldTurn, romToConvert, takeTry, takeUpgrade, upgradable, upgradeEnded } from './convert-again.ts';
import { VERSIONS } from './import-kind.ts';
import type { KeptRom } from './kept-rom.ts';
import type { ImportMeta } from './store.ts';

const kept: KeptRom = { game: 'platinum', sha1: 'p'.repeat(40), bytes: 1 };
const heartgold: KeptRom = { game: 'heartgold', sha1: 'h', bytes: 1 };
const meta = (extra: Partial<ImportMeta> = {}): ImportMeta => ({ key: 'k', romSha1: kept.sha1, romName: 'Test ROM', importerVersion: 'platinum-1', files: 1, bytes: 1, importedAt: 'now', ...extra });

describe('the ROM a start without a playable game converts', () => {
  it('is the kept one, for the game it was kept with or when a cut-off conversion left none', () => {
    expect(romToConvert([meta()], kept)).toBe(kept);
    expect(romToConvert([], kept)).toBe(kept);
    expect(romToConvert([meta({ addon: 'hgss-followers', romSha1: 'h' })], kept)).toBe(kept);
  });

  it('is none without a kept ROM, or beside another game or language', () => {
    expect(romToConvert([meta()], null)).toBeNull();
    expect(romToConvert([meta({ romSha1: 'another' })], kept)).toBeNull();
    expect(romToConvert([meta({ base: 'heartgold', romSha1: 'h' })], kept)).toBeNull();
  });
});

describe('the ROM a start without HeartGold converts', () => {
  it('is the kept one, beside any game, unless the add-on is of another ROM', () => {
    const addon = meta({ addon: 'hgss-followers', romSha1: 'h', importerVersion: 'hgss-1' });
    expect(heartGoldToConvert([meta(), addon], heartgold)).toBe(heartgold);
    expect(heartGoldToConvert([meta()], heartgold)).toBe(heartgold);
    expect(heartGoldToConvert([meta(), { ...addon, romSha1: 'another' }], heartgold)).toBeNull();
    expect(heartGoldToConvert([meta(), addon], null)).toBeNull();
  });
});

describe('the imports that steps bring to this version', () => {
  const steps = [
    { from: 'platinum-1', to: 'platinum-2', rom: true },
    { from: 'platinum-2', to: VERSIONS.platinum, rom: false },
    { from: 'hgss-1', to: VERSIONS.addon, rom: false },
  ];
  const keys = (imports: ImportMeta[], ...rom: KeptRom[]) => upgradable(imports, rom, steps).map(({ meta, path }) => `${meta.importerVersion} in ${path.length}`);
  const second = meta({ importerVersion: 'platinum-2' });
  const addon = meta({ addon: 'hgss-followers', romSha1: 'h', importerVersion: 'hgss-1' });

  it('are those with every step to it, each kind by its own versions', () => {
    expect(keys([second, addon])).toEqual(['platinum-2 in 1', 'hgss-1 in 1']);
    expect(keys([meta({ importerVersion: 'platinum-0' }), meta({ importerVersion: VERSIONS.platinum })], kept)).toEqual([]);
  });

  it('are those whose ROM is kept when a step reads it', () => {
    expect(keys([meta()], kept)).toEqual(['platinum-1 in 2']);
    expect(keys([meta()])).toEqual([]);
    expect(keys([meta({ romSha1: 'another language' })], kept)).toEqual([]);
    const reads = [{ from: 'hgss-1', to: VERSIONS.addon, rom: true }];
    expect(upgradable([addon], [kept, heartgold], reads)).toHaveLength(1);
    expect(upgradable([addon], [kept], reads)).toEqual([]);
  });

  it('are none that a newer import has replaced already', () => {
    expect(keys([second, meta({ key: 'new', importerVersion: VERSIONS.platinum }), addon], kept)).toEqual(['hgss-1 in 1']);
  });
});

describe('the tries', () => {
  let stored: Map<string, string>;
  let refuse: boolean;
  beforeEach(() => {
    stored = new Map();
    refuse = false;
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (refuse) throw new Error('refused');
        stored.set(k, v);
      },
      removeItem: (k: string) => void stored.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('of an upgrade are three that were cut off, and none is used up by one that ended', () => {
    for (let i = 0; i < 5; i++) {
      expect(takeUpgrade()).toBe(true);
      upgradeEnded();
    }
    expect([takeUpgrade(), takeUpgrade(), takeUpgrade(), takeUpgrade()]).toEqual([true, true, true, false]);
    giveTryBack();
    expect(takeUpgrade()).toBe(true);
  });

  it('of a conversion is taken once, until a start finds the game whole', () => {
    expect(takeTry()).toBe(true);
    expect(takeTry()).toBe(false);
    giveTryBack();
    expect(takeTry()).toBe(true);
  });

  it('of a conversion is there again for a newer version', () => {
    takeTry();
    for (const k of stored.keys()) stored.set(k, 'platinum-0');
    expect(takeTry()).toBe(true);
  });

  it('of a conversion is not taken when it cannot be remembered', () => {
    refuse = true;
    expect(takeTry()).toBe(false);
    expect(heartGoldTurn()).toBeNull();
  });

  it('of HeartGold: once by itself, then said once, then left to the player, until it is whole or a newer version is there', () => {
    expect([heartGoldTurn(), heartGoldTurn(), heartGoldTurn(), heartGoldTurn()]).toEqual(['convert', 'tell', null, null]);
    for (const k of stored.keys()) stored.set(k, 'hgss-0 told');
    expect(heartGoldTurn()).toBe('convert');
    heartGoldTold();
    expect(heartGoldTurn()).toBeNull();
    heartGoldReady();
    expect(heartGoldTurn()).toBe('convert');
    // Platinum's is its own.
    expect(takeTry()).toBe(true);
  });
});
