/**
 * The menus in a German game on the fixture pack (its new game's language set to 5, our own names; no ROM text):
 * the naming screen's keyboard, typed input and gift-code prompt, and the Pokédex search's A–Z order and name groups.
 * The naming screen of a Japanese and a Korean one, on keyboards of the test's own.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, GERMAN, JAPANESE, KOREAN, readPackFolder, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, type AppHost, type AppModel, type AppRequest, type GameState, type NamingView, type NewGame, type Registries, type Species } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { createApp, dexLists, NO_QUERY, searchDex } from './index.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const pack = readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture');
const { registries, loaded } = loadGamePacks([pack]);
const record = [...registries.newGame.values()][0]!;

/** A German game's keyboard for these tests: our own rows, with umlauts. */
const KEYBOARD = [0, 1, 2].map((page) => ['ABCDEFGHIJ ,.', 'KLMNOPQRST ’-', 'UVWXYZ     “„', page === 1 ? 'äüöß         ' : 'ÄÜÖ          ', '0123456789   '].map((r) => (page === 1 ? r.replace(/[A-Z]/g, (c) => c.toLowerCase()) : r)));

/** The fixture as a German game, `names` replacing species names by id. */
function german(names: Record<string, string> = {}): Registries {
  const species = new Map([...registries.species].map(([id, s]): [Id, Species] => [id, names[id] ? { ...s, name: names[id] } : s]));
  return { ...registries, species, newGame: new Map([[record.id, { ...record, language: GERMAN, keyboard: KEYBOARD } as NewGame]]) };
}

function open(reg: Registries, request: AppRequest): AppModel {
  const host: AppHost = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => 'location', useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
  return createApp(request, { registries: reg, state: newGameState(record, reg, loaded.order, 1), log: { stub: () => {} }, host });
}
const naming = (app: AppModel) => app.view() as NamingView;
const tap = (app: AppModel, t: string) => app.step({ held: [], pressed: [], touch: null, tap: t });
const player: AppRequest = { app: 'naming', kind: 'player', initial: '', maxLength: 7, gender: 'male', pokemon: null };

describe('the naming screen in the game language', () => {
  it('English: the US pages; umlauts typed on a keyboard are not taken', () => {
    const app = open(registries, player);
    expect(naming(app).keys[3]!.join('')).toBe('             ');
    tap(app, 'type:Jürgen');
    expect(naming(app).text).toBe('Jrgen');
  });

  it('German: the pack’s keyboard, its keys pressed and typed', () => {
    const app = open(german(), player);
    expect(naming(app).keys[3]!.join('')).toBe('ÄÜÖ          ');
    tap(app, 'key:3:2');
    tap(app, 'page:1');
    expect(naming(app).keys[3]!.join('')).toBe('äüöß         ');
    tap(app, 'key:3:3');
    tap(app, 'type:„ü“');
    expect(naming(app).text).toBe('Öß„ü“');
  });

  it('asks for the gift code in the game language', () => {
    const gift: AppRequest = { app: 'naming', kind: 'gift-code', initial: '', maxLength: 8, gender: 'male', pokemon: null };
    expect(naming(open(registries, gift)).prompt).toBe('Gift code?');
    expect(naming(open(german(), gift)).prompt).toBe('Geschenkcode?');
  });
});

describe('the naming screen in a Japanese and a Korean game', () => {
  const pages = (first: string[]) => first.map((row) => [row, ...Array<string>(4).fill('　'.repeat(13))]);
  const asian = (language: number, keyboard: string[][], chars = ''): Registries => ({
    ...registries,
    fonts: new Map([...registries.fonts].map(([id, f]) => [id, { ...f, chars: f.chars + chars }])),
    newGame: new Map([[record.id, { ...record, language, keyboard } as NewGame]]),
  });
  const japanese = asian(JAPANESE, pages(['あかさたなはまやらわ　゛゜', 'アカサタナハマヤラワ　゛゜', 'ＡＢＣＤＥＦＧＨＩＪＫＬＭ', '！？、。「」　　　　　　　']));
  const korean = asian(KOREAN, pages(['ㄱㄴㄷㄹㅁㅂㅅㅇㅏㅓㅗㅜㅣ', 'ABCDEFGHIJKLM', '!?           ']), '가각나낙');
  const name: AppRequest = { ...player, maxLength: 5 };
  const press = (app: AppModel, ...buttons: Button[]) => {
    for (const b of buttons) {
      app.step({ held: [b], pressed: [b], touch: null });
      app.step({ held: [], pressed: [], touch: null });
    }
  };

  it('Japanese: the mark keys, by the cursor, a touch and R', () => {
    const app = open(japanese, name);
    press(app, 'right', 'a');
    expect(naming(app).text).toBe('か');
    press(app, 'left', 'left', 'left', 'a');
    expect(naming(app)).toMatchObject({ text: 'が', cursor: { row: 0, col: 11 } });
    expect(naming(app).press).toBeUndefined();
    tap(app, 'key:0:5');
    tap(app, 'key:0:12');
    expect(naming(app).text).toBe('がぱ');
    press(app, 'up', 'r');
    expect(naming(app).text).toBe('がは');
    // Never the option's lowercase page: the second one is katakana.
    expect(naming(app).page).toBe(0);
  });

  it('Japanese: four page buttons, BACK and OK, in the home row and by Select', () => {
    const app = open(japanese, name);
    expect(naming(app).pages).toHaveLength(4);
    const stops: number[] = [];
    press(app, 'up');
    for (let i = 0; i < 6; i++) {
      stops.push(naming(app).cursor.col);
      press(app, 'right');
    }
    expect([stops, naming(app).cursor.col]).toEqual([[0, 1, 2, 3, 4, 5], 0]);
    press(app, 'select', 'select', 'select');
    expect(naming(app).page).toBe(3);
    press(app, 'select');
    expect(naming(app).page).toBe(0);
    tap(app, 'page:3');
    tap(app, 'key:0:0');
    tap(app, 'type:Abcd');
    expect(naming(app)).toMatchObject({ text: '！Ａｂｃｄ', cursor: { row: -1 } });
  });

  it('Korean: letters go together; the page change ends the syllable, and then a full name is at OK', () => {
    const app = open(korean, { ...name, maxLength: 2 });
    for (const key of [0, 8, 1, 8]) tap(app, `key:0:${key}`);
    expect(naming(app)).toMatchObject({ text: '가나', composing: true, cursor: { row: 0, col: 8 } });
    tap(app, 'key:0:0');
    expect(naming(app).text).toBe('가낙');
    press(app, 'up', 'b');
    expect(naming(app).text).toBe('가나');
    tap(app, 'page:1');
    expect(naming(app)).toMatchObject({ text: '가나', page: 1, cursor: { row: -1, col: 4 } });
    expect(naming(app).composing).toBeUndefined();
    tap(app, 'erase');
    expect(naming(app).text).toBe('가');
    // R is the Japanese game's.
    press(app, 'r', 'r');
    expect(naming(app).text).toBe('가');
  });

  it('Korean: an input method’s syllables and single letters are typed', () => {
    const app = open(korean, name);
    tap(app, 'type:각');
    tap(app, 'type:ㄱㅏ');
    expect(naming(app)).toMatchObject({ text: '각가', composing: true });
  });
});

describe('the Pokédex search in the game language', () => {
  it('orders A–Z by letters alone and files umlauts under their letter', () => {
    const reg = german({ 'fixture:SPECIES_MOSSLET': 'ÖLMOOS', 'fixture:SPECIES_EMBERKIT': 'O-LMA', 'fixture:SPECIES_DRIPLING': 'OLM' });
    const { national, types } = dexLists(reg);
    const all = national.map((e) => e.species.id);
    const state = { pokedex: { obtained: true, national: true, seen: all, caught: all } } as unknown as GameState;
    const names = (name: number) => searchDex(national, { ...NO_QUERY, order: 1, name }, state, types, GERMAN).map((e) => e.species.name);
    // MNO: OLM, O-LMA (OLMA), ÖLMOOS (OLMOOS) — the code-unit order would put O-LMA first and ÖLMOOS after Z.
    expect(names(5).filter((n) => n.startsWith('O') || n.startsWith('Ö'))).toEqual(['OLM', 'O-LMA', 'ÖLMOOS']);
  });
});
