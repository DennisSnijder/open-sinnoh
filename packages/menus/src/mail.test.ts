/**
 * Mail on the fixture pack with our own stationery table, sentences and texts: writing from the party and the bag, the
 * party's MAIL menu, the MAILBOX, and the PC's refusal.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, readPackFolder, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, EASY_CHAT_BANKS, EASY_CHAT_SENTENCE_BANKS, giveItem, itemCount, setupPokemon, type AppHost, type AppModel, type AppRequest, type GameState, type MailboxView, type MailView, type EasyChatView, type PartyView, type Registries, type TextBank } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { newMail } from '@opensinnoh/services';
import { EASY_CHAT_MESSAGES } from './easy-chat.ts';
import { createApp } from '../../../tests/fixtures/settled.ts';
import { MAIL_MESSAGES } from './mail.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const pack = readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture');
const { registries: base, loaded } = loadGamePacks([pack]);
const id = (s: string) => `fixture:${s}` as Id;
const LETTER = id('ITEM_LEAF_LETTER');
const STONE = [...base.items.values()].find((i) => i.pocket === 'items' && !i.preventToss)!.id;

/** The fixture with a stationery table and Easy Chat banks. */
const registries: Registries = (() => {
  const texts = new Map(base.texts);
  const banks = new Map(base.textBanks);
  const text = (name: string, t: string) => (texts.set(id(name), { id: id(name), text: t } as never), id(name));
  for (const n of [...MAIL_MESSAGES, ...EASY_CHAT_MESSAGES, 'EasyChat_Text_ChooseWordOrPhrase', ...Array.from({ length: 12 }, (_, i) => `pl_msg_00000408_${String(i).padStart(5, '0')}`)]) text(n, n);
  text('pl_msg_00000408_00006', 'What about {var 0}?');
  const bank = (name: string, messages: Id[]) => banks.set(id(name), { ...([...base.textBanks.values()][0] as TextBank), id: id(name), messages });
  for (const b of EASY_CHAT_BANKS) bank(b, [text(`${b}_0`, `${b} zero`), text(`${b}_1`, `${b} one`)]);
  for (const b of EASY_CHAT_SENTENCE_BANKS) bank(b, [text(`${b}_0`, 'See {var 0},\n{var 1}!'), text(`${b}_1`, 'Bye.')]);
  const game = [...base.newGame.values()][0]!;
  const mail = [...base.items.values()].filter((i) => i.pocket === 'mail').map((i) => ({ item: i.id, ink: ['#000', '#888'] as [string, string], writeInk: ['#111', '#999'] as [string, string] }));
  return { ...base, texts, textBanks: banks, newGame: new Map([[game.id, { ...game, mail }]]) } as Registries;
})();

function fresh(): GameState {
  const s = newGameState([...registries.newGame.values()][0]!, registries, loaded.order, 1);
  s.party.push(setupPokemon(s, registries, 0, id('SPECIES_MOSSLET'), 12), setupPokemon(s, registries, 1, id('SPECIES_DRIPLING'), 9));
  for (const m of s.party) m.heldItem = null;
  for (const p of Object.values(s.bag)) p.length = 0;
  return s;
}
function open(s: GameState, request: AppRequest): AppModel {
  const host: AppHost = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => 'location', useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
  return createApp(request, { registries, state: s, log: { stub: (k, m) => { if (k !== 'audio:sequence-missing') throw new Error(`${k}: ${m}`); } }, host });
}
const idle = { held: [] as Button[], pressed: [] as Button[], touch: null };
const press = (app: AppModel, ...buttons: Button[]) => {
  let result = null;
  for (const b of buttons) {
    result = app.step({ held: [b], pressed: [b], touch: null }) ?? result;
    result = app.step(idle) ?? result;
  }
  return result;
};
const tap = (app: AppModel, ...taps: string[]) => {
  let result = null;
  for (const t of taps) result = app.step({ ...idle, tap: t }) ?? result;
  return result;
};
const view = <V>(app: AppModel) => app.view() as V;
/** The party member's action `label`. */
const act = (app: AppModel, slot: number, label: string) => {
  tap(app, `slot:${slot}`);
  const i = view<PartyView>(app).menu!.entries.findIndex((e) => e.label === label);
  expect(i, label).toBeGreaterThanOrEqual(0);
  tap(app, `menu:${i}`);
};
const MAIL_ENTRY = 'PartyMenu_Text_Mail';
/** Fills line 0 with the first general sentence and two words, and confirms. */
function writeLine(app: AppModel): void {
  tap(app, 'field:0');
  expect(view<EasyChatView>(app)).toMatchObject({ app: 'easy-chat', mode: 'slots', slots: ['', ''], sentence: { lines: [['See ', 0, ','], [1, '!']] } });
  tap(app, 'slot:0', 'group:6', 'word:0');
  expect(view<EasyChatView>(app)).toMatchObject({ mode: 'slots', cursor: 1 });
  tap(app, 'slot:1', 'group:5', 'word:0', 'yes');
}
/** The field party's ITEM → GIVE → the mail pocket's first item for `slot`. */
function giveLetter(app: AppModel, s: GameState): void {
  act(app, 0, base.texts.get(id('PartyMenu_Text_Item'))!.text);
  tap(app, 'menu:0');
  tap(app, `pocket:${Object.keys(s.bag).indexOf('mail')}`, 'row:0');
}
const start = (s: GameState) => {
  const app = open(s, { app: 'start-menu' });
  tap(app, 'entry:0');
  if (view(app) && (app.view() as { app: string }).app !== 'party') throw new Error(`not the party: ${(app.view() as { app: string }).app}`);
  return app;
};

describe('mail', () => {
  it('writing on given stationery: a sentence with words, then the Pokémon holds the Mail', () => {
    const s = fresh();
    giveItem(s, registries, LETTER, 2);
    const app = start(s);
    giveLetter(app, s);
    expect(view<MailView>(app)).toMatchObject({ app: 'mail', write: true, cursor: 0, sentences: ['', '', ''] });
    tap(app, 'confirm');
    expect(view<MailView>(app).message).toMatchObject({ waiting: true });
    tap(app, 'next');
    writeLine(app);
    expect(view<MailView>(app).sentences[0]).toContain('See TEXT_BANK_PEOPLE_WORDS');
    const score = s.records.score;
    press(app, 'start', 'a');
    expect(view<PartyView>(app)).toMatchObject({ app: 'party' });
    expect(view<PartyView>(app).message).not.toBeNull();
    expect(s.party[0]).toMatchObject({ heldItem: LETTER, mail: { item: LETTER, writer: { name: s.names.player, id: s.trainerId } } });
    expect(s.party[0]!.mail!.icons.map((i) => i.species)).toEqual([id('SPECIES_MOSSLET'), id('SPECIES_DRIPLING')]);
    expect(itemCount(s, LETTER)).toBe(1);
    expect(s.records.counts[45]).toBe(1);
    expect(s.records.score).toBeGreaterThanOrEqual(score);
  });

  it('stopping gives nothing; an item in hand goes to the Bag once the Mail is written', () => {
    const s = fresh();
    giveItem(s, registries, LETTER, 1);
    s.party[0]!.heldItem = STONE;
    const app = start(s);
    giveLetter(app, s);
    while (view<PartyView>(app).yesNo === null) tap(app, 'next');
    tap(app, 'yes');
    press(app, 'b');
    expect(view<MailView>(app).yesNo).not.toBeNull();
    tap(app, 'yes');
    expect([s.party[0]!.heldItem, itemCount(s, LETTER)]).toEqual([STONE, 1]);
    giveLetter(app, s);
    while (view<PartyView>(app).yesNo === null) tap(app, 'next');
    tap(app, 'yes');
    writeLine(app);
    tap(app, 'confirm');
    expect([s.party[0]!.heldItem, itemCount(s, LETTER), itemCount(s, STONE)]).toEqual([LETTER, 0, 1]);
  });

  it('MAIL in the party: READ, TAKE to the PC, TAKE into the Bag without the message, no other item over it', () => {
    const s = fresh();
    const hold = () => Object.assign(s.party[0]!, { heldItem: LETTER, mail: newMail(s, LETTER, 0) });
    hold();
    giveItem(s, registries, STONE, 1);
    const app = start(s);
    act(app, 0, MAIL_ENTRY);
    tap(app, 'menu:0');
    expect(view<MailView>(app)).toMatchObject({ app: 'mail', write: false, writer: s.names.player });
    press(app, 'a');
    act(app, 0, MAIL_ENTRY);
    tap(app, 'menu:1', 'yes');
    expect(view<PartyView>(app).message!.text).toBe('PartyMenu_Text_MailWasSentToYourPC');
    expect([s.mailbox.length, s.party[0]!.heldItem, s.party[0]!.mail]).toEqual([1, null, undefined]);
    hold();
    tap(app, 'next');
    act(app, 0, MAIL_ENTRY);
    tap(app, 'menu:1', 'no', 'yes');
    expect([itemCount(s, LETTER), s.party[0]!.heldItem, s.party[0]!.mail]).toEqual([1, null, undefined]);
    // A full mailbox keeps the Mail where it is.
    s.mailbox = Array.from({ length: 20 }, () => newMail(s, LETTER, 0));
    hold();
    tap(app, 'next');
    act(app, 0, MAIL_ENTRY);
    tap(app, 'menu:1', 'yes');
    expect(view<PartyView>(app).message!.text).toBe('PartyMenu_Text_MailboxIsFull');
    expect(s.party[0]!.mail).toBeDefined();
  });

  it('the MAILBOX: READ, GIVE to empty hands only, ERASE into the Bag or onto a new Mail; empty, it closes', () => {
    const s = fresh();
    s.mailbox = [newMail(s, LETTER, 0), { ...newMail(s, LETTER, 0), writer: { name: 'Wren', id: 7, gender: 'female' } }, newMail(s, LETTER, 0)];
    s.party[1]!.heldItem = STONE;
    const app = open(s, { app: 'mailbox' });
    const box = () => view<MailboxView>(app);
    expect(box().rows[1]).toEqual({ name: 'Wren', gender: 'female' });
    tap(app, 'row:1');
    expect(box().message!.text).toBe('What about Wren?');
    tap(app, 'menu:0');
    expect(view<MailView>(app).writer).toBe('Wren');
    press(app, 'b');
    tap(app, 'row:1', 'menu:2', 'slot:1');
    expect(view<PartyView>(app).message!.text).toBe('PartyMenu_Text_MonHoldingItemCannotHoldMail');
    tap(app, 'next');
    expect(box().message!.text).toBe('pl_msg_00000408_00011');
    tap(app, 'next', 'row:1', 'menu:2', 'slot:0', 'next');
    expect(s.party[0]!.mail!.writer.name).toBe('Wren');
    expect(box().rows.length).toBe(2);
    // ERASE, not held: the paper goes to the Bag.
    tap(app, 'row:0', 'menu:1', 'yes', 'no');
    expect([s.mailbox.length, itemCount(s, LETTER), box().message!.text]).toEqual([1, 1, 'pl_msg_00000408_00009']);
    // ERASE, a new Mail on the paper for a Pokémon whose item goes to the Bag.
    tap(app, 'next', 'row:0', 'menu:1', 'yes', 'yes', 'slot:1');
    while (view<PartyView>(app).yesNo === null) tap(app, 'next');
    tap(app, 'yes');
    writeLine(app);
    tap(app, 'confirm');
    expect(s.party[1]).toMatchObject({ heldItem: LETTER, mail: { writer: { name: s.names.player } } });
    expect([s.mailbox.length, itemCount(s, STONE), itemCount(s, LETTER)]).toEqual([0, 1, 1]);
    let result = null;
    for (let i = 0; i < 4 && !result; i++) result = tap(app, 'next');
    expect(result).toEqual({ app: 'mailbox' });
  });

  it('a letter with a word the lists no longer offer is read as it was written', () => {
    const s = fresh();
    s.mailbox = [{ ...newMail(s, LETTER, 0), sentences: [{ template: id(`${EASY_CHAT_SENTENCE_BANKS[3]}_0`), words: [id('TEXT_BANK_MOVE_NAMES_UPPERCASE_0'), id('TEXT_BANK_ABILITY_NAMES_UPPERCASE_0')] }, null, null] }];
    const app = open(s, { app: 'mailbox' });
    tap(app, 'row:0', 'menu:0');
    expect(view<MailView>(app).sentences[0]).toBe('See TEXT_BANK_MOVE_NAMES_UPPERCASE zero,\nTEXT_BANK_ABILITY_NAMES_UPPERCASE zero!');
  });

  it('sentences turn with left and right and keep the words', () => {
    const s = fresh();
    giveItem(s, registries, LETTER, 1);
    const app = start(s);
    giveLetter(app, s);
    tap(app, 'field:2', 'slot:0', 'group:6', 'word:0');
    press(app, 'right');
    expect(view<EasyChatView>(app)).toMatchObject({ slots: [], cursor: 0, sentence: { lines: [['Bye.']] } });
    press(app, 'left');
    expect(view<EasyChatView>(app).slots[0]).toContain('PEOPLE');
    press(app, 'right', 'a', 'a', 'a');
    expect(view<MailView>(app)).toMatchObject({ app: 'mail', sentences: ['', '', 'Bye.'] });
  });
});
