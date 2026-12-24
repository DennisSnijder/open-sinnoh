import { afterEach, describe, expect, it } from 'vitest';
import { blankFlash } from '../../../tests/fixtures/cart-save.ts';
import { cartFacts, isCartFile } from './cart-save.ts';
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
      listTitle: 'Not brought over',
      list: ['2 contest and dress-up photos', 'TV reports about you'],
    });
    setLanguage('de');
    expect(cartFacts(RESULT, () => 'Mosslet')).toMatchObject({ rows: [['Name', 'Ari'], ['Orden', '3'], ['Spielzeit', '9:05'], ['Team', expect.anything()], ['PC-Boxen', '14 Pokémon']], listTitle: 'Nicht übernommen' });
  });
});
