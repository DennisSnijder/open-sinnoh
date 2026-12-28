import { afterEach, describe, expect, it } from 'vitest';
import type { BattlerView } from '@opensinnoh/contracts';
import type { Game } from '@opensinnoh/game';
import { setLanguage } from '../strings/index.ts';
import { markedText } from '@opensinnoh/text';
import { Announcer, announceFrame, healthLines, spokenName } from './announce.ts';

const make = () => {
  const said: string[] = [];
  return { said, a: new Announcer((t) => said.push(t)) };
};

describe('message pages', () => {
  it('a page is announced once, when it is finished, never while it types', () => {
    const { a, said } = make();
    a.message('He', false, 0);
    a.message('Hello', false, 100);
    a.message('Hello there!', false, 200);
    expect(said).toEqual([]);
    a.message('Hello there!\nHow are you?', true, 300);
    a.message('Hello there!\nHow are you?', true, 400);
    expect(said).toEqual(['Hello there! How are you?']);
  });

  it('a page that closes by itself is announced once it has stopped changing', () => {
    const { a, said } = make();
    a.message('Saved.', false, 0);
    a.message('Saved.', false, 1000);
    expect(said).toEqual([]);
    a.message('Saved.', false, 1600);
    a.message('Saved.', false, 2000);
    expect(said).toEqual(['Saved.']);
  });

  it('the next page and an identical page after a clear are announced again', () => {
    const { a, said } = make();
    a.message('One.', true, 0);
    a.message('', false, 10);
    a.message('One.', true, 20);
    a.message(null, false, 30);
    a.message('One.', true, 40);
    expect(said).toEqual(['One.', 'One.', 'One.']);
  });

  it('a page that scrolls repeats only its last line, which is not read twice', () => {
    const { a, said } = make();
    a.message('The first line.\nThe second line.', true, 0);
    a.message('The second line.\nThe third line.', true, 10);
    expect(said).toEqual(['The first line. The second line.', 'The third line.']);
    // A new message is a new start.
    a.message(null, false, 20);
    a.message('The third line.\nAnd more.', true, 30);
    expect(said.at(-1)).toBe('The third line. And more.');
  });
});

describe('choices', () => {
  it('say the cursor row when it changes, not every frame, and again after the choice closes', () => {
    const { a, said } = make();
    a.choice('yesno', 'YES');
    a.choice('yesno', 'YES');
    a.choice('yesno', 'NO');
    a.choice('yesno', null);
    a.choice('yesno', 'NO');
    expect(said).toEqual(['YES', 'NO', 'NO']);
  });
});

describe('the game', () => {
  const field = (view: object, battle?: object, rest: object = {}) => ({ inBattle: () => !!battle, battle: battle ? { view: () => battle } : null, scripts: { view: () => ({ message: null, yesNo: null, menu: null, ...view }) }, mapPopup: () => null, blackOutScreen: () => null, ...rest }) as unknown as Game;

  it('reads the field message, the YES/NO cursor and a scripted menu row with its place', () => {
    const { a, said } = make();
    announceFrame(a, field({ message: { text: 'Will you go?', waitingForInput: true } }), null, 0);
    announceFrame(a, field({ message: { text: 'Will you go?', waitingForInput: true }, yesNo: { yes: 'YES', no: 'NO', cursor: 0 } }), null, 1);
    announceFrame(a, field({ yesNo: { yes: 'YES', no: 'NO', cursor: 1 } }), null, 2);
    announceFrame(a, field({ menu: { entries: ['Bag', 'Party'], cursor: 1 } }), null, 3);
    expect(said).toEqual(['Will you go?', 'YES', 'NO', 'Party, 2 of 2']);
  });

  it('reads a coloured text as its words, without the pocket\'s picture, and PKMN as letters', () => {
    const { a, said } = make();
    announceFrame(a, field({ message: { text: markedText('In the {color 2}♈{color 0}ITEMS\nPocket, {color 1}₧₦ Trainer{color 0}.'), waitingForInput: true } }), null, 0);
    expect(said).toEqual(['In the ITEMS Pocket, PKMN Trainer.']);
  });

  it('reads the battle message when it is complete and the command card cursor', () => {
    const { a, said } = make();
    announceFrame(a, field({}, { message: { text: 'A wild Starly\nappeared!', done: false } }), null, 0);
    announceFrame(a, field({}, { message: { text: 'A wild Starly\nappeared!', done: true } }), 'FIGHT', 1);
    announceFrame(a, field({}, { message: null }), 'BAG', 2);
    expect(said).toEqual(['A wild Starly appeared!', 'FIGHT', 'BAG']);
  });

  it('reads the healthboxes once a turn, after its question and before the cursor, and keeps them to read again', () => {
    const said: string[] = [];
    let kept: string[] = [];
    const a = new Announcer((t) => said.push(t), (l) => (kept = l));
    const ask = { text: 'What will Skylet do?', done: true };
    const battlers = [battler({ hp: 13 }), battler({ battler: 0, side: 'player', name: 'Skylet', hp: 15, status: 'poison' })];
    announceFrame(a, field({}, { message: ask, prompt: { kind: 'command' }, battlers }), 'FIGHT', 0);
    announceFrame(a, field({}, { message: ask, prompt: { kind: 'fight' }, battlers }), 'Gust Peck, Flying, PP 35 of 35', 1);
    announceFrame(a, field({}, { message: ask, prompt: { kind: 'command' }, battlers }), 'FIGHT', 2);
    const health = ['Skylet, 15 of 19 HP, Poisoned.', 'Foe Burrowbit, about 65 percent HP.'];
    expect(said).toEqual([ask.text, health.join(' '), 'FIGHT', 'Gust Peck, Flying, PP 35 of 35', 'FIGHT']);
    expect(kept).toEqual(health);
    // The turn plays, then the next one asks: said again.
    announceFrame(a, field({}, { message: null, prompt: null, battlers }), null, 3);
    announceFrame(a, field({}, { message: null, prompt: { kind: 'command' }, battlers }), null, 4);
    expect(said.at(-1)).toBe(health.join(' '));
    announceFrame(a, field({}), null, 5);
    expect(kept).toEqual([]);
  });

  it("reads a place's name as its board comes, once, and the blackout's words", () => {
    const { a, said } = make();
    const board = { mapPopup: () => ({ name: 'Lantern Town' }) };
    announceFrame(a, field({}, undefined, board), null, 0);
    announceFrame(a, field({}, undefined, board), null, 1);
    announceFrame(a, field({}), null, 2);
    announceFrame(a, field({}, undefined, board), null, 3);
    announceFrame(a, field({}, undefined, { blackOutScreen: () => ({ text: 'Dawn scurried\nto safety…' }) }), null, 4);
    expect(said).toEqual(['Lantern Town', 'Lantern Town', 'Dawn scurried to safety…']);
  });
});

const battler = (b: Partial<BattlerView>) => ({ battler: 1, side: 'enemy', name: 'Burrowbit', hp: 19, maxHp: 19, status: 'none', healthbox: { visible: true, dx: 0 }, ...b }) as BattlerView;

describe('the healthboxes in words', () => {
  // Test files share workers: every test leaves the app in English.
  afterEach(() => setLanguage('en'));
  const foe = (b: Partial<BattlerView>) => healthLines({ battlers: [battler(b)] })[0];

  it("tells a foe's HP no nearer than its bar: full, or to 5 %, never full or empty when it is not", () => {
    expect(foe({})).toBe('Foe Burrowbit, full HP.');
    expect(foe({ hp: 499, maxHp: 500 })).toBe('Foe Burrowbit, about 95 percent HP.');
    // 251 and 249 of 500 are a pixel apart at most.
    expect(foe({ hp: 251, maxHp: 500 })).toBe(foe({ hp: 249, maxHp: 500 }));
    expect(foe({ hp: 1, maxHp: 500 })).toBe('Foe Burrowbit, about 5 percent HP.');
    expect(foe({ hp: 0 })).toBe('Foe Burrowbit, Fainted.');
  });

  it('leaves out a Pokémon with no healthbox on screen, and speaks German in a German game', () => {
    expect(healthLines({ battlers: [battler({ healthbox: { visible: false, dx: 0 } })] })).toEqual([]);
    setLanguage('de');
    expect(foe({ hp: 10, status: 'burn' })).toBe('Gegner Burrowbit, etwa 50 Prozent KP, Verbrannt.');
  });
});

it("a cursor's button is said by its own label, else its text", () => {
  const button = (label: string | null, textContent: string) => ({ getAttribute: () => label, textContent }) as unknown as Element;
  expect(spokenName(button('Gust Peck, Flying, PP 35 of 35', 'Gust PeckPP35/35'))).toBe('Gust Peck, Flying, PP 35 of 35');
  expect(spokenName(button(null, ' FIGHT '))).toBe('FIGHT');
  expect(spokenName(null)).toBeNull();
});

it('the same line is said again only once it changed', () => {
  const { a, said } = make();
  for (const text of ['Next: the gym', 'Next: the gym', 'Next: the lake']) a.line('objective', text);
  expect(said).toEqual(['Next: the gym', 'Next: the lake']);
});
