import { afterEach, describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { blankFlash } from '../../../tests/fixtures/cart-save.ts';
import { cartFacts, exportFacts, isCartFile } from './cart-save.ts';
import { setLanguage } from './strings/index.ts';

const RESULT: Parameters<typeof cartFacts>[0] = {
  state: {} as never,
  summary: {
    name: 'Ari', gender: 'female', badges: 3, playTime: { hours: 9, minutes: 5, seconds: 1 }, boxed: 14, zone: 'platinum:X',
    party: [{ species: 'platinum:A', form: 0, nickname: 'Moos', level: 12, isEgg: false }, { species: 'platinum:A', form: 0, nickname: null, level: 3, isEgg: false }, { species: 'platinum:A', form: 0, nickname: null, level: 1, isEgg: true }],
  },
  dropped: [{ code: 'photos', count: 2 }, { code: 'tv', count: 1 }],
};

describe('a picked save file', () => {
  afterEach(() => setLanguage('en'));

  it('is told apart by its bytes: our saves are text, a cartridge is not', () => {
    expect(isCartFile(new TextEncoder().encode('{"names": "Zoë ♀"}'))).toBe(false);
    expect(isCartFile(blankFlash())).toBe(true);
    expect(isCartFile(new Uint8Array(4))).toBe(true);
  });

  it('is summed up in plain words, in both languages', () => {
    expect(cartFacts(RESULT, () => 'Mosslet')).toEqual({
      rows: [['Name', 'Ari'], ['Badges', '3'], ['Play time', '9:05'], ['Party', ['Moos (Mosslet), Lv. 12', 'Mosslet, Lv. 3', 'Egg']], ['PC boxes', '14 Pokémon']],
      lists: [{ title: 'Not brought over', items: ['2 contest and dress-up photos', 'TV reports about you'] }],
    });
    setLanguage('de');
    expect(cartFacts(RESULT, () => 'Mosslet')).toMatchObject({ rows: [['Name', 'Ari'], ['Orden', '3'], ['Spielzeit', '9:05'], ['Team', expect.anything()], ['PC-Boxen', '14 Pokémon']], lists: [{ title: 'Nicht übernommen' }] });
  });

  it('taken into the save here says what stays from that too, and what has no room', () => {
    expect(cartFacts(RESULT, () => 'Mosslet', { kept: [{ code: 'johto', count: 1 }, { code: 'wonderCards', count: 1 }], noRoom: 2 }).lists).toEqual([
      { title: 'Stays from your save here', items: ['Everything from Johto: badges, the Pokégear, the story there', '1 Wonder Card and gifts not picked up'] },
      { title: 'Not brought over', items: ['2 contest and dress-up photos', 'TV reports about you', '2 Pokémon or items of your save here: there is no room beside the file\'s'] },
    ]);
  });

  it('of ours says where the game goes on and what stays, Platinum\'s badges alone', () => {
    const state = { names: { player: 'Ari', rival: 'Bo' }, badges: ['platinum:BADGE_ID_COAL', 'hgss:BADGE_HIVE'] as Id[], playTime: { hours: 9, minutes: 5, seconds: 1 } };
    expect(exportFacts(state, { left: [{ code: 'center', count: 1 }, { code: 'items', count: 1 }] }, 'Canalave City')).toEqual({
      rows: [['Name', 'Ari'], ['Badges', '1'], ['Play time', '9:05'], ['Goes on in', 'Canalave City']],
      lists: [{ title: 'Not in the file', items: ['The place you saved in: the file goes on outside the last Pokémon Center in Sinnoh', '1 kind of item that Platinum does not have'] }],
    });
  });
});
