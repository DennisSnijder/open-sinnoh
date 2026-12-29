/** Using items from the bag: what each says and plays, on the fixture pack and items made for it. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, type AppHost, type BagView, type BerryTagView, type GameState, type Item, type PartyView, type Registries } from '@opensinnoh/contracts';
import { teachTm } from '@opensinnoh/services';
import { audioTrace, fixtureAudio, withFieldSounds } from '../../../tests/fixtures/audio.ts';
import { f, mon, newState, registries } from '../../world/src/testing.ts';
import { printing } from '../../../tests/fixtures/settled.ts';
import { createApp } from './index.ts';

const base = registries.items.get(f('ITEM_TONIC'))!;
let number = 600;
const made = (name: string, extra: Partial<Item>): Item => ({ ...base, id: f(`ITEM_${name}`), name, battleUse: 0, battlePocket: 0, partyUse: undefined, sourceIndex: (number += 1), ...extra });
/** A friendship berry (the Pomeg Berry's flags and numbers, on Attack). */
const BERRY = made('SOFT_BERRY', {
  pocket: 'berries',
  sourceIndex: 169,
  fieldUse: 1,
  partyUse: { flags: ['giveAtkEvs', 'giveFriendshipLow', 'giveFriendshipMed', 'giveFriendshipHigh'], stages: {}, evs: { attack: -10 }, hp: 0, pp: 0, friendship: [10, 5, 2] } as Item['partyUse'],
});
const key = (name: string, fieldUse: number) => made(name, { pocket: 'key_items', fieldUse, preventToss: true, plural: base.plural });
const MADE = [BERRY, made('HARD_BERRY', { pocket: 'berries', sourceIndex: 149 }), key('BLACK_FLUTE', 19), key('WHITE_FLUTE', 19), key('POINT_CARD', 19), key('PAL_PAD', 10), key('VS_RECORDER', 23)];
const withItems = { ...withFieldSounds(registries), items: new Map([...registries.items, ...MADE.map((i) => [i.id, i] as const)]) };
const record = [...registries.newGame.values()][0]!;
const sprite = [...registries.sprites.keys()][0]!;
const soft = { item: BERRY.id, stageHours: 1, drain: 1, baseYield: 1, sprites: { growing: sprite, blooming: sprite, fruit: sprite }, flavors: [10, 0, 0, 0, 5] as [number, number, number, number, number], smoothness: 20 };
const TAG_TEXTS: Record<string, string> = {
  BerryTag_Text_BerryTag: 'TAG', BerryTag_Text_Spicy: 'HOT', BerryTag_Text_Dry: 'DUSTY', BerryTag_Text_Sweet: 'SUGARY', BerryTag_Text_Bitter: 'SHARP', BerryTag_Text_Sour: 'TART',
  BerryTag_Text_LabelSize: 'LONG', BerryTag_Text_Size: '{var 0}.{var 1} in', BerryTag_Text_LabelFirm: 'FEEL', BerryTag_Text_SuperHard: 'Like stone',
  pl_msg_00000424_00000: 'Hard', pl_msg_00000424_00001: 'Soft', pl_msg_00000423_00000: 'A hard one.', pl_msg_00000423_00001: 'A soft one.',
};
/** With berry tables, as Platinum has: the hard berry is number 1 and measured, the soft one number 2. */
const regs: Registries = {
  ...withItems,
  newGame: new Map([[record.id, { ...record, berries: { berries: [{ ...soft, item: f('ITEM_HARD_BERRY'), size: 20, firmness: 5 }, soft] } as unknown as typeof record.berries }]]),
  texts: new Map([...registries.texts, ...Object.entries(TAG_TEXTS).map(([name, text]) => [f(name), { id: f(name), text }] as const)]),
};

function open(state: GameState, h: Partial<AppHost> = {}) {
  const audio = fixtureAudio(regs, state);
  const sounds = audioTrace(audio, regs, () => state.tick);
  const stubs: string[] = [];
  const host: AppHost = { sound: audio, options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK, ...h };
  const app = createApp({ app: 'start-menu' }, { registries: regs, state, host, log: { stub: (k) => void stubs.push(k) } });
  const step = (press?: Button | { tap: string }) => {
    const button = typeof press === 'string' ? press : undefined;
    app.step({ held: button ? [button] : [], pressed: button ? [button] : [], touch: null, ...(typeof press === 'object' ? press : {}) });
    audio.tick();
    state.tick++;
  };
  /** The message to its end. */
  const read = () => { for (let i = 0; i < 400 && printing(app); i++) step(); };
  const tap = (...taps: string[]) => taps.forEach((t) => step({ tap: t }));
  const wait = (n: number) => { for (let i = 0; i < n; i++) step(); };
  const started = () => sounds.splice(0).filter((s) => s.op === 'start').map((s) => s.source);
  /** The sounds until `source` starts. */
  const hear = (source: number) => {
    const heard = started();
    for (let i = 0; i < 200 && !heard.includes(source); i++) {
      step();
      heard.push(...started());
    }
    return heard;
  };
  const bag = () => app.view() as BagView;
  const party = () => app.view() as PartyView;
  const v = app.view();
  if (v.app !== 'start-menu') throw new Error('not the start menu');
  tap(`entry:${v.entries.findIndex((e) => e.id === 'bag')}`);
  sounds.length = 0;
  return { app, state, step, read, tap, wait, started, hear, bag, party, stubs };
}

function stateWith(bag: Partial<Record<string, { item: Id; count: number }[]>>): GameState {
  const s = newState();
  s.party = [mon('SPECIES_MOSSLET', 10), mon('SPECIES_DRIPLING', 10)];
  Object.assign(s.bag, bag);
  return s;
}

describe('friendship berries (PartyMenuCB_UseItem_SubtractEVs)', () => {
  const use = (evs: number, friendship: number) => {
    const s = stateWith({ berries: [{ item: BERRY.id, count: 2 }] });
    s.party[0]!.evs.attack = evs;
    s.party[0]!.friendship = friendship;
    const g = open(s);
    g.tap('pocket:4', 'row:0', 'menu:1');
    g.started();
    g.tap('slot:0');
    return { ...g, mon: s.party[0]!, left: s.bag.berries![0]!.count };
  };

  it('the EVs fall and friendship rises: both lines, without the healing sound', () => {
    const g = use(20, 100);
    expect(g.mon).toMatchObject({ evs: { attack: 10 }, friendship: 105 });
    expect(g.left).toBe(1);
    expect(g.started()).not.toContain(1516);
    g.read();
    expect(g.party().message!.text).toBe('Mosslet likes you more.');
    g.step('a');
    g.read();
    expect(g.party().message!.text).toBe('But its Power dropped!');
  });

  it('friendship is full: only the EVs fall', () => {
    const g = use(20, 255);
    expect(g.mon).toMatchObject({ evs: { attack: 10 }, friendship: 255 });
    g.read();
    expect(g.party().message!.text).toBe('Mosslet could not like you more!');
  });

  it('no EVs left: friendship alone uses the berry up', () => {
    const g = use(0, 100);
    expect(g.mon).toMatchObject({ evs: { attack: 0 }, friendship: 105 });
    expect(g.left).toBe(1);
    g.read();
    expect(g.party().message!.text).toBe('Mosslet likes you more.');
    g.step('a');
    g.read();
    expect(g.party().message!.text).toBe('Its Power is as low as it gets.');
  });

  it('neither can change: no effect, the berry stays', () => {
    const g = use(0, 255);
    expect(g.left).toBe(2);
    g.read();
    expect(g.party().message!.text).toBe('That would do nothing.');
    g.started();
    g.step('a');
    expect(g.started()).toEqual([]);
  });
});

describe('learning a move from the menus: its sounds hold the message', () => {
  it('a TM into a free slot: the PC beep on "booted up", the fanfare on the learned line', () => {
    const g = open(stateWith({ tmhms: [{ item: f('ITEM_LESSON_DIG'), count: 1 }] }));
    g.tap('pocket:3', 'row:0');
    g.started();
    g.tap('menu:0');
    expect(g.hear(1549)).toEqual([1500, 1549]);
    // The text is there; the message waits for the sound.
    expect(g.bag().message).toEqual({ text: 'Opened a lesson.', waiting: false, page: 'Opened a lesson.' });
    g.step('a');
    expect(g.bag().message!.text).toBe('Opened a lesson.');
    g.wait(20);
    expect(g.bag().message).toEqual({ text: 'Opened a lesson.', waiting: true });
    g.step('a');
    g.read();
    g.step('a');
    g.read();
    g.tap('yes');
    g.started();
    g.tap('slot:0');
    expect(g.hear(1155)).toContain(1155);
    // The message waits for the fanfare.
    g.step('b');
    expect(g.party()).toMatchObject({ app: 'party', message: { waiting: false } });
    g.read();
    // The last line: no arrow, and its press sounds (PARTY_MENU_STATE_WAIT_AB_PRESS_BEFORE_FADE).
    expect(g.party().message!.arrow).toBeUndefined();
    expect(g.party().message).toMatchObject({ waiting: true });
    g.started();
    g.step('a');
    expect(g.started()).toEqual([1500]);
    expect(g.bag().app).toBe('bag');
  });

  it('a machine\'s move raises friendship (FRIENDSHIP_EVENT_LEARN_TMHM), up to 200', () => {
    for (const [before, after] of [[70, 71], [199, 200], [200, 200]]) {
      const s = stateWith({ tmhms: [{ item: f('ITEM_LESSON_DIG'), count: 1 }] });
      s.party[0]!.friendship = before!;
      teachTm(s, regs, 0, f('ITEM_LESSON_DIG'), null);
      expect(s.party[0]!.friendship).toBe(after);
    }
  });

  it('a full set: "Poof!" on the forgotten move, then the fanfare', () => {
    const s = stateWith({ tmhms: [{ item: f('ITEM_LESSON_DIG'), count: 1 }] });
    s.party[0] = mon('SPECIES_MOSSLET', 16);
    expect(s.party[0].moves).toHaveLength(4);
    const g = open(s);
    const until = (text: string) => {
      for (let i = 0; i < 200; i++) {
        if ((g.app.view() as PartyView).message?.text === text) return;
        g.step(i % 2 ? 'a' : undefined);
      }
      throw new Error(`never read "${text}"`);
    };
    g.tap('pocket:3', 'row:0', 'menu:0');
    until('Drop which skill?');
    g.step('a');
    // The first move, and FORGET.
    g.step('a');
    g.step('up');
    g.started();
    g.step('a');
    expect(g.hear(1510)).toContain(1510);
    until('Then...');
    g.started();
    g.step('a');
    // LEVELUP_STATE_LEARNED_MOVE: the press itself is silent.
    expect(g.hear(1155)).toEqual([1155]);
  });
});

describe('items whose USE speaks in the bag (UseItemInBag, BagContext_FormatUsageMessage)', () => {
  const use = (name: string, change: (s: GameState) => void = () => {}) => {
    const s = stateWith({ key_items: [{ item: f(`ITEM_${name}`), count: 1 }] });
    change(s);
    const g = open(s);
    g.tap('pocket:7', 'row:0');
    expect(g.bag().menu!.entries[0]!.label).toBe('USE');
    g.started();
    g.tap('menu:0');
    g.read();
    return g;
  };

  it('the flutes play nothing, stay in the bag and set the encounters\' flute, the last one played', () => {
    const g = use('BLACK_FLUTE');
    expect(g.bag().message!.text).toBe('Ari played the\nBLACK_FLUTE.');
    expect(g.started()).toEqual([1500]);
    g.step('a');
    g.read();
    expect(g.bag().message!.text).toBe('Creatures keep away.');
    expect(g.state).toMatchObject({ flute: 'black', bag: { key_items: [{ count: 1 }] } });
    expect(use('WHITE_FLUTE', (s) => (s.flute = 'black')).state.flute).toBe('white');
  });

  it('the Point Card counts the Battle Points', () => {
    expect(use('POINT_CARD').bag().message!.text).toBe('Marks saved: 0');
  });

  it('the Pal Pad and the Vs. Recorder are refused, and counted as missing', () => {
    for (const name of ['PAL_PAD', 'VS_RECORDER']) {
      const g = use(name);
      expect(g.bag().message).not.toBeNull();
      expect(g.stubs).toEqual([`menus:item-use:${f(`ITEM_${name}`)}`]);
    }
  });
});

describe('the pockets\' cursors (BagCursor)', () => {
  it('each pocket keeps its row over a switch, a use and closing the bag; a shorter pocket stops at its end', () => {
    const s = stateWith({ items: ['LAMP_OIL', 'REPEL', 'SHARE_CHARM'].map((n) => ({ item: f(`ITEM_${n}`), count: 1 })), medicine: [{ item: f('ITEM_TONIC'), count: 1 }] });
    const g = open(s);
    g.step('down');
    g.step();
    g.step('down');
    expect(g.bag().cursor).toBe(2);
    g.step('right');
    expect(g.bag()).toMatchObject({ pocket: 1, cursor: 0 });
    g.step('left');
    expect(g.bag()).toMatchObject({ pocket: 0, cursor: 2 });
    g.step('b');
    g.step('a');
    expect(g.bag()).toMatchObject({ app: 'bag', pocket: 0, cursor: 2 });
    s.bag.items = [{ item: f('ITEM_REPEL'), count: 1 }];
    expect(g.bag().cursor).toBe(1);
  });
});

describe('moving an item within its pocket (SELECT)', () => {
  const items = ['LAMP_OIL', 'REPEL', 'SHARE_CHARM', 'LUCKY_CHARM'];
  const start = () => {
    const g = open(stateWith({ items: items.map((n) => ({ item: f(`ITEM_${n}`), count: 1 })), berries: [{ item: BERRY.id, count: 1 }] }));
    const order = () => g.state.bag.items!.map((i) => i.item.slice('fixture:ITEM_'.length));
    return { ...g, order };
  };

  it('puts it before the row under the cursor, the end included, and leaves the cursor on it', () => {
    const g = start();
    g.step('select');
    expect(g.started()).toEqual([1500]);
    expect(g.bag()).toMatchObject({ moving: 0, message: { text: 'Put the Lamp Oil where?', waiting: false } });
    g.step('right');
    expect(g.bag().pocket).toBe(0);
    g.step('down');
    g.step();
    g.step('down');
    g.step('a');
    expect(g.order()).toEqual(['REPEL', 'LAMP_OIL', 'SHARE_CHARM', 'LUCKY_CHARM']);
    expect(g.bag()).toMatchObject({ cursor: 1, message: null });
    expect(g.bag()).not.toHaveProperty('moving');
    g.step('select');
    g.step('up');
    g.step();
    g.step('up');
    g.step('select');
    expect(g.order()).toEqual(['REPEL', 'SHARE_CHARM', 'LUCKY_CHARM', 'LAMP_OIL']);
  });

  it('B leaves it; a tapped row gives its place; `move` picks up and puts down', () => {
    const g = start();
    g.step('select');
    g.step('down');
    g.step('b');
    expect(g.order()).toEqual(items);
    expect(g.bag().app).toBe('bag');
    g.tap('move', 'row:3');
    expect(g.order()).toEqual(['REPEL', 'SHARE_CHARM', 'LUCKY_CHARM', 'LAMP_OIL']);
    g.tap('move', 'row:0');
    expect(g.order()).toEqual(['LAMP_OIL', 'REPEL', 'SHARE_CHARM', 'LUCKY_CHARM']);
    g.tap('move', 'move');
    expect(g.order()).toEqual(['LAMP_OIL', 'REPEL', 'SHARE_CHARM', 'LUCKY_CHARM']);
  });

  it('not in the sorted pockets, nor on CLOSE BAG', () => {
    const g = start();
    g.tap('pocket:4');
    g.started();
    g.step('select');
    expect(g.bag()).toMatchObject({ canMove: false });
    expect(g.started()).toEqual([]);
    g.tap('pocket:0');
    g.step('up');
    expect(g.bag().cursor).toBe(4);
    g.step('select');
    expect(g.bag()).not.toHaveProperty('moving');
  });
});

describe('a berry\'s CHECK TAG', () => {
  it('opens its tag, up and down read the pocket\'s others, and the bag\'s cursor follows', () => {
    const g = open(stateWith({ berries: [{ item: f('ITEM_HARD_BERRY'), count: 1 }, { item: BERRY.id, count: 3 }] }));
    g.tap('pocket:4', 'row:0');
    expect(g.bag().menu!.entries[0]!.label).toBe('READ TAG');
    g.tap('menu:0');
    const tag = () => g.app.view() as BerryTagView;
    // 20 mm is 0.8 inches.
    expect(tag()).toMatchObject({ app: 'berry-tag', number: '01', name: 'Hard', description: 'A hard one.', size: { label: 'LONG', value: '0.8 in' }, firmness: { value: 'Like stone' }, previous: false, next: true });
    g.step('up');
    expect(tag().berry).toBe(0);
    g.step('down');
    expect(tag()).toMatchObject({ number: '02', name: 'Soft', size: null, firmness: null, previous: true, next: false });
    expect(tag().flavors.map((x) => x.value)).toEqual([10, 0, 0, 0, 5]);
    g.step();
    g.step('down');
    g.step('b');
    expect(g.bag()).toMatchObject({ app: 'bag', cursor: 1, menu: null });
  });
});

it('tossing names more than one by the plural (BufferPocketSlotItemNamePlural)', () => {
  const g = open(stateWith({ items: [{ item: f('ITEM_LAMP_OIL'), count: 5 }] }));
  g.tap('row:0', 'menu:1');
  g.step('up');
  g.step('a');
  g.read();
  expect(g.bag().message!.text).toBe('Drop 2\nLamp Oils?');
  g.tap('yes');
  g.read();
  expect(g.bag().message!.text).toBe('Dropped 2 Lamp Oils.');
});
