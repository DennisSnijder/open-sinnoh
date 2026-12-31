/**
 * The naming screen on the real ROM's keyboard and font (OPENSINNOH_NDS_ROM), headless, in the ROM's language: a name
 * entered key by key, the Japanese mark keys and the Korean syllables, and one typed on a real keyboard.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_DEVICE_OPTIONS, type AppHost, type NamingView } from '@opensinnoh/contracts';
import { DEFAULT_CLOCK, ENGLISH, JAPANESE, KOREAN, nameLengths, type Button } from '@opensinnoh/core';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { gameLanguage } from '@opensinnoh/services';
import { romPacks, romSlice, typedName } from '../rom.ts';

/** The keys touched (`page:<n>` a page button, `R` the button), what the name reads then, and what is left as BACK takes it apart. */
const BY_KEYS: Record<number, { keys: string[]; name: string; back: string[] }> = {
  [ENGLISH]: { keys: ['A', 'C', 'page:1', 'e'], name: 'ACe', back: ['AC', 'A', ''] },
  [JAPANESE]: { keys: ['ひ', '゜', 'か', '゛', 'page:1', 'ツ', 'R', 'R', 'R', 'page:2', 'ｚ', 'page:3', '♫'], name: 'ぴがッｚ♫', back: ['ぴがッｚ', 'ぴがッ', 'ぴが', 'ぴ', ''] },
  [KOREAN]: { keys: [...'ㅎㅏㄴㄱㅡㄹㄷㅏㄹㄱㅣ', 'page:1', 'z'], name: '한글달기z', back: ['한글달기', '한글달', '한글', '한', ''] },
};

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('the naming screen on the ROM (OPENSINNOH_NDS_ROM)', () => {
  const open = () => {
    const { registries, loaded } = loadGamePacks(romPacks(romSlice().pack));
    const language = gameLanguage(registries);
    const host: AppHost = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => 'location', useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
    const app = createApp({ app: 'naming', kind: 'player', initial: '', maxLength: nameLengths(language).trainer, gender: 'male', pokemon: null }, { registries, state: newGameState([...registries.newGame.values()][0]!, registries, loaded.order, 1), log: { stub: () => {} }, host });
    const view = () => app.view() as NamingView;
    const tap = (t: string) => app.step({ held: [], pressed: [], touch: null, tap: t });
    const press = (b: Button) => app.step({ held: [b], pressed: [b], touch: null });
    const key = (c: string) => {
      const row = view().keys.findIndex((r) => r.includes(c));
      if (row < 0) throw new Error(`no key ${c} on page ${view().page}: ${view().keys.map((r) => r.join('')).join(' ')}`);
      tap(`key:${row}:${view().keys[row]!.indexOf(c)}`);
    };
    return { registries, language, view, tap, press, key };
  };

  it('a name entered key by key, and taken back', ({ skip }) => {
    const { language, view, tap, press, key } = open();
    const sample = BY_KEYS[language];
    skip(!sample, 'no sample in this language');
    for (const k of sample!.keys) {
      if (k.startsWith('page:')) tap(k);
      // After a touch the first press only shows the cursor.
      else if (k === 'R') press('r');
      else key(k);
    }
    expect(view().text).toBe(sample!.name);
    for (const left of sample!.back) {
      tap('back');
      expect(view().text).toBe(left);
    }
  });

  it('a name typed on a real keyboard, no longer than the game has it', () => {
    const { registries, language, view, tap } = open();
    const length = nameLengths(language).trainer;
    tap('type:Abcdefghijkl');
    expect(view().text).toBe([...typedName(registries, 'Abcdefghijkl')].slice(0, length).join(''));
    expect([...view().text]).toHaveLength(length);
    expect(tap('ok')).toEqual({ app: 'naming', name: view().text });
  });

  it('every key enters its character, and the font draws every one', () => {
    const { registries, view, tap } = open();
    const { chars } = registries.fonts.get([...registries.newGame.values()][0]!.messageFont)!;
    const missing: string[] = [];
    for (let page = 0; page < view().pages.length; page++) {
      tap(`page:${page}`);
      for (const c of view().keys.flat()) if (!'゛゜'.includes(c) && !chars.includes(c)) missing.push(c);
    }
    expect(missing).toEqual([]);
  });
});
