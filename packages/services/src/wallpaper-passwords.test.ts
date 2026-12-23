/** The PC wallpaper passwords over a word bank of our own. */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { makeWallpaperPassword } from '../../../tests/fixtures/wallpaper-password.ts';
import { passwordWallpaper } from './wallpaper-passwords.ts';

const BANK = Array.from({ length: 300 }, (_, i) => `t:WORD_${i}` as Id);

describe('passwordWallpaper (decomp wallpaper_passwords.c)', () => {
  it('reads each wallpaper from the trainer\'s own password, by the id\'s low half', () => {
    for (const trainer of [0, 1, 0x00ff, 0x1234, 0xbeef, 0xffff, 0x7_1234])
      for (let w = 0; w < 8; w++) expect(passwordWallpaper(BANK, trainer, makeWallpaperPassword(BANK, trainer & 0xffff, w)), `${trainer} ${w}`).toBe(w);
  });

  it('refuses another trainer\'s, changed or unknown words, and wallpapers past the eight', () => {
    const [a, b, c, d] = makeWallpaperPassword(BANK, 0x1234, 3);
    expect(passwordWallpaper(BANK, 0x1235, [a, b, c, d])).toBeNull();
    expect(passwordWallpaper(BANK, 0x1234, [b, a, c, d])).toBeNull();
    expect(passwordWallpaper(BANK, 0x1234, [a, b, c, 't:NOT_IN_THE_BANK' as Id])).toBeNull();
    expect(passwordWallpaper(BANK, 0x1234, makeWallpaperPassword(BANK, 0x1234, 8))).toBeNull();
    let found = 0;
    for (let i = 0; i < 2000; i++) if (passwordWallpaper(BANK, 0x1234, [BANK[i % 300]!, BANK[(i * 7) % 300]!, BANK[(i * 13) % 300]!, BANK[(i * 31) % 300]!]) !== null) found++;
    expect(found).toBe(0);
  });
});
