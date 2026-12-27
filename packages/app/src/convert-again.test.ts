/** When the game converts again from the kept ROM, and that it never does so twice by itself. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { giveTryBack, romToConvert, takeTry } from './convert-again.ts';
import type { ImportMeta } from './store.ts';

const kept = { sha1: 'p'.repeat(40), bytes: 1 };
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

describe('the one try', () => {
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

  it('is taken once, until a start finds the game whole', () => {
    expect(takeTry()).toBe(true);
    expect(takeTry()).toBe(false);
    giveTryBack();
    expect(takeTry()).toBe(true);
  });

  it('is there again for a newer version', () => {
    takeTry();
    for (const k of stored.keys()) stored.set(k, 'platinum-0');
    expect(takeTry()).toBe(true);
  });

  it('is not taken when it cannot be remembered', () => {
    refuse = true;
    expect(takeTry()).toBe(false);
  });
});
