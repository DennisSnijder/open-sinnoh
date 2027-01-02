/** The Easy Chat word picker over a small dictionary: groups and letters, the closed ones, the cursor's ways, the buttons. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, JAPANESE, KOREAN, readPackFolder, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, EASY_CHAT_BANKS, type AppHost, type EasyChatView, type GameState, type Registries, type TextBank } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { easyChatWord } from '@opensinnoh/services';
import { EASY_CHAT_MESSAGES } from './easy-chat.ts';
import { createApp } from './index.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const { registries: base, loaded } = loadGamePacks([readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture')]);
const id = (s: string) => `fixture:${s}` as Id;
const WORDS: Partial<Record<(typeof EASY_CHAT_BANKS)[number], string[]>> = {
  TEXT_BANK_MOVE_NAMES_UPPERCASE: ['-----', 'NUDGE', 'LEAP', 'MIST'],
  TEXT_BANK_PEOPLE_WORDS: ['AUNT', 'BROTHER', 'ÉLAN', 'EVERYONE', 'NUDGE', ...Array.from({ length: 13 }, (_, i) => `PAL ${String(i).padStart(2, '0')}`)],
  TEXT_BANK_FEELINGS: ['GLAD', '¿GOT IT?'],
};
const dictionary = (WORDS: Partial<Record<(typeof EASY_CHAT_BANKS)[number], string[]>>, language?: number): Registries => {
  const texts = new Map(base.texts);
  const banks = new Map(base.textBanks);
  const text = (name: string, t: string) => (texts.set(id(name), { id: id(name), text: t } as never), id(name));
  for (const n of EASY_CHAT_MESSAGES) text(n, n);
  for (const b of EASY_CHAT_BANKS) banks.set(id(b), { ...([...base.textBanks.values()][0] as TextBank), id: id(b), messages: (WORDS[b] ?? []).map((w, i) => text(`${b}_${i}`, w)) });
  const newGame = new Map([...base.newGame].map(([k, v]) => [k, { ...v, ...(language === undefined ? {} : { language }) }]));
  return { ...base, texts, textBanks: banks, newGame } as Registries;
};
const ENGLISH_WORDS = dictionary(WORDS);

function open(words: 1 | 2, change: (s: GameState) => void = () => {}, registries = ENGLISH_WORDS) {
  const state = newGameState([...registries.newGame.values()][0]!, registries, loaded.order, 1);
  change(state);
  const host: AppHost = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => 'location', useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
  const app = createApp({ app: 'easy-chat', words }, { registries, state, log: { stub: () => {} }, host });
  const idle = { held: [] as Button[], pressed: [] as Button[], touch: null };
  return {
    view: () => app.view() as EasyChatView,
    tap: (...taps: string[]) => taps.map((tap) => app.step({ ...idle, tap })).at(-1),
    press: (...buttons: Button[]) => buttons.map((b) => (app.step({ held: [b], pressed: [b], touch: null }) ?? app.step(idle))).at(-1),
  };
}

describe('Easy Chat', () => {
  it('closed groups say so; the moves open once the game was completed, in two halves', () => {
    const before = open(1);
    before.tap('slot:0');
    expect(before.view().groups).toHaveLength(13);
    expect(before.view().groups.flatMap((g, i) => (g.empty ? [] : [i]))).toEqual([6, 9, 12]);
    expect(before.view().groups[2]!.label).toBe('EasyChatGroups_Text_QuestionMarks');
    before.tap('group:2');
    expect(before.view().mode).toBe('groups');
    const after = open(1, (s) => (s.records.hallOfFame = '2026-01-01'));
    after.tap('slot:0', 'group:2');
    expect(after.view().words).toEqual(['LEAP']);
    after.press('b');
    after.tap('group:3');
    expect(after.view().words).toEqual(['MIST', 'NUDGE']);
  });

  it('SELECT and the buttons turn to the letters: every open word once, an accent and a leading ¿ under their letter, the rest under "!"', () => {
    const p = open(1, (s) => (s.records.hallOfFame = '2026-01-01'));
    p.press('select', 'a');
    expect(p.view()).toMatchObject({ mode: 'groups', by: 'letter', cursor: 0 });
    expect(p.view().groups.map((g) => g.label).join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ!EasyChatGroups_Text_Cancel');
    p.tap('group:4');
    expect(p.view().words).toEqual(expect.arrayContaining(['ÉLAN', 'EVERYONE']));
    p.press('b');
    p.tap('group:6');
    expect(p.view().words).toEqual(expect.arrayContaining(['GLAD', '¿GOT IT?']));
    p.press('b');
    p.tap('group:13');
    expect(p.view().words).toEqual(['NUDGE']);
    // From the words, the other mode's lists.
    p.tap('by:group');
    expect(p.view()).toMatchObject({ mode: 'groups', by: 'group', cursor: 0 });
  });

  it('the Korean game has the fourteen consonants, a doubled one under the single one, figures and Latin letters under "!"', () => {
    const p = open(1, (s) => (s.records.hallOfFame = '2026-01-01'), dictionary({ TEXT_BANK_MOVE_NAMES_UPPERCASE: ['-----', '10킬로', '바람', '사과', '아침'], TEXT_BANK_PEOPLE_WORDS: ['까치', '가족', '하루', 'TV'] }, KOREAN));
    p.press('select', 'a');
    expect(p.view().groups.slice(0, -1).map((g) => g.label.normalize('NFKD')).join('')).toBe('ᄀᄂᄃᄅᄆᄇᄉᄋᄌᄎᄏᄐᄑᄒ!');
    expect([0, 6, 7, 14].map((i) => p.view().groups[i]!.at)).toEqual([{ x: 30, y: 18 }, { x: 150, y: 18 }, { x: 30, y: 38 }, { x: 170, y: 38 }]);
    const words = (g: number) => (p.tap(`group:${g}`), p.view().words);
    expect(words(0)).toEqual(['가족', '까치']);
    p.press('b');
    expect(words(14)).toEqual(['10킬로', 'TV']);
    // The last row is one longer: "!" goes up to CANCEL.
    p.press('b', 'up');
    expect(p.view().cursor).toBe(15);
    p.tap('by:group');
    expect(words(2)).toEqual(['10킬로', '바람']);
    p.press('b');
    expect(words(3)).toEqual(['사과', '아침']);
  });

  it('"..." is the first greeting and under "!"; what no list of the ROM has is not offered', () => {
    const bank = (length: number, named: Record<number, string>) => Array.from({ length }, (_, i) => named[i] ?? `WORD ${i}`);
    const registries = dictionary({
      TEXT_BANK_MOVE_NAMES_UPPERCASE: bank(468, { 0: '-', 449: 'JUDGMENT', 464: 'DARK VOID', 465: 'SEED FLARE' }),
      TEXT_BANK_POKEMON_TYPE_NAMES: ['NORMAL', ...Array.from({ length: 8 }, () => 'FLYING'), '???', 'FIRE'],
      TEXT_BANK_ABILITY_NAMES_UPPERCASE: bank(124, { 0: ' -', 121: 'MULTITYPE', 123: 'BAD DREAMS' }),
      TEXT_BANK_GREETINGS: ['HELLO', 'AAH', '...'],
    });
    const p = open(1, (s) => (s.records.hallOfFame = '2026-01-01'), registries);
    p.tap('slot:0', 'group:7');
    expect(p.view().words).toEqual(['...', 'AAH', 'HELLO']);
    p.press('b');
    const listed = [3, 4].flatMap((g) => {
      p.tap(`group:${g}`);
      const { words } = p.view();
      p.press('b');
      return words;
    });
    expect(listed).toContain('FIRE');
    expect(listed.filter((w) => !/^WORD/.test(w)).sort()).toEqual(['FIRE', 'FLYING', 'NORMAL']);
    p.tap('by:letter', 'group:26');
    expect(p.view().words).toEqual(['...']);
  });

  it("the Japanese game's letters are the kana table: marks, small and katakana letters under their own, the cursor's ways as there", () => {
    const words = ['アメ', 'ガム', 'ぎんが', 'ヴェ－ル', 'ナッツ', 'わたし', 'ＧＴＳ', 'トマト'];
    const p = open(1, (s) => (s.records.hallOfFame = '2026-01-01'), dictionary({ TEXT_BANK_PEOPLE_WORDS: words, TEXT_BANK_MOVE_NAMES_UPPERCASE: ['－－－', '１０まんボルト', 'とびはねる', 'なみのり'] }, JAPANESE));
    p.press('select', 'a');
    const { groups } = p.view();
    expect(groups.map((g) => g.label).slice(0, -1).join('')).toBe('あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわ！');
    expect([0, 19, 20, 35, 43, 44].map((i) => groups[i]!.at)).toEqual([{ x: 0, y: 0 }, { x: 52, y: 48 }, { x: 78, y: 0 }, { x: 156, y: 0 }, { x: 156, y: 16 }, { x: 169, y: 16 }]);
    const under = (letter: string) => {
      p.tap(`group:${groups.findIndex((g) => g.label === letter)}`);
      const { words } = p.view();
      p.press('b');
      return words;
    };
    expect(['あ', 'う', 'か', 'き', 'と', 'な', 'わ', '！'].map(under)).toEqual([['アメ'], ['ヴェ－ル'], ['ガム'], ['ぎんが'], ['とびはねる', 'トマト'], ['ナッツ', 'なみのり'], ['わたし'], ['１０まんボルト', 'ＧＴＳ']]);
    p.tap('by:group', 'by:letter');
    p.press('left');
    expect(p.view().cursor).toBe(37);
    p.press('left', 'down', 'down');
    expect(p.view().cursor).toBe(45);
    p.tap('by:group', 'group:2');
    expect(p.view().words).toEqual(['１０まんボルト', 'とびはねる']);
  });

  it('the cursor goes around the rows, and through CANCEL back to its column', () => {
    const p = open(1);
    p.press('a', 'left');
    expect(p.view().cursor).toBe(2);
    p.press('up');
    expect(p.view().cursor).toBe(12);
    p.press('up');
    expect(p.view().cursor).toBe(11);
    p.press('down', 'down');
    expect(p.view().cursor).toBe(2);
    p.press('select', 'left', 'down', 'down');
    expect(p.view().cursor).toBe(26);
    p.press('right');
    expect(p.view().cursor).toBe(20);
    p.press('left', 'left', 'down', 'a');
    expect(p.view().mode).toBe('slots');
  });

  it('the words scroll by rows and by pages', () => {
    const p = open(1);
    p.tap('slot:0', 'group:6');
    // Eighteen words: nine rows, five of them shown.
    expect(p.view()).toMatchObject({ top: 0, rows: 5 });
    expect(p.view().words).toHaveLength(18);
    p.press('right', 'down', 'down', 'down', 'down', 'down');
    expect(p.view()).toMatchObject({ cursor: 11, top: 1 });
    p.press('r');
    expect(p.view()).toMatchObject({ cursor: 17, top: 4 });
    p.tap('up');
    expect(p.view()).toMatchObject({ cursor: 9, top: 0 });
  });

  it('CONFIRM wants every blank, CANCEL and B ask first; the words come back by their numbers', () => {
    const p = open(2);
    p.press('down', 'a');
    expect(p.view()).toMatchObject({ buttons: { cursor: 0 }, message: { text: 'pl_msg_00000437_00007' } });
    p.press('a', 'right', 'a');
    expect(p.view().message!.text).toBe('pl_msg_00000437_00008');
    p.tap('no');
    p.tap('slot:0', 'group:9', `word:${id('TEXT_BANK_FEELINGS_0')}`);
    expect(p.view()).toMatchObject({ mode: 'slots', cursor: 1, slots: ['GLAD', ''] });
    p.tap('slot:1', 'group:6', `word:${id('TEXT_BANK_PEOPLE_WORDS_0')}`);
    expect(p.view().message!.text).toBe('pl_msg_00000437_00006');
    // Not yet: CONFIRM asks again.
    p.tap('no', 'confirm');
    expect(p.tap('yes')).toEqual({ app: 'easy-chat', words: [easyChatWord(ENGLISH_WORDS, 'TEXT_BANK_FEELINGS', 0), easyChatWord(ENGLISH_WORDS, 'TEXT_BANK_PEOPLE_WORDS', 0)] });
  });
});
