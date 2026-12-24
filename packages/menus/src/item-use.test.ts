/** Using items from the bag: what each says and plays, on the fixture pack and items made for it. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, type AppHost, type BagView, type GameState, type Item, type PartyView, type Registries } from '@opensinnoh/contracts';
import { teachTm } from '@opensinnoh/services';
import { audioTrace, fixtureAudio, withFieldSounds } from '../../../tests/fixtures/audio.ts';
import { f, mon, newState, registries } from '../../world/src/testing.ts';
import { createApp } from './index.ts';

const base = registries.items.get(f('ITEM_TONIC'))!;
const made = (name: string, extra: Partial<Item>): Item => ({ ...base, id: f(`ITEM_${name}`), name, battleUse: 0, battlePocket: 0, partyUse: undefined, ...extra });
/** A friendship berry (the Pomeg Berry's flags and numbers, on Attack). */
const BERRY = made('SOFT_BERRY', {
  pocket: 'berries',
  sourceIndex: 169,
  fieldUse: 1,
  partyUse: { flags: ['giveAtkEvs', 'giveFriendshipLow', 'giveFriendshipMed', 'giveFriendshipHigh'], stages: {}, evs: { attack: -10 }, hp: 0, pp: 0, friendship: [10, 5, 2] } as Item['partyUse'],
});
const regs: Registries = { ...withFieldSounds(registries), items: new Map([...registries.items, [BERRY.id, BERRY]]) };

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
  const tap = (...taps: string[]) => taps.forEach((t) => step({ tap: t }));
  const wait = (n: number) => { for (let i = 0; i < n; i++) step(); };
  const started = () => sounds.splice(0).filter((s) => s.op === 'start').map((s) => s.source);
  const bag = () => app.view() as BagView;
  const party = () => app.view() as PartyView;
  const v = app.view();
  if (v.app !== 'start-menu') throw new Error('not the start menu');
  tap(`entry:${v.entries.findIndex((e) => e.id === 'bag')}`);
  sounds.length = 0;
  return { app, state, step, tap, wait, started, bag, party, stubs };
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
    g.tap('pocket:4', 'row:0', 'menu:0');
    g.started();
    g.tap('slot:0');
    return { ...g, mon: s.party[0]!, left: s.bag.berries![0]!.count };
  };

  it('the EVs fall and friendship rises: both lines, without the healing sound', () => {
    const g = use(20, 100);
    expect(g.mon).toMatchObject({ evs: { attack: 10 }, friendship: 105 });
    expect(g.left).toBe(1);
    expect(g.started()).not.toContain(1516);
    expect(g.party().message!.text).toBe('Mosslet likes you more.');
    g.step('a');
    expect(g.party().message!.text).toBe('But its Power dropped!');
  });

  it('friendship is full: only the EVs fall', () => {
    const g = use(20, 255);
    expect(g.mon).toMatchObject({ evs: { attack: 10 }, friendship: 255 });
    expect(g.party().message!.text).toBe('Mosslet could not like you more!');
  });

  it('no EVs left: friendship alone uses the berry up', () => {
    const g = use(0, 100);
    expect(g.mon).toMatchObject({ evs: { attack: 0 }, friendship: 105 });
    expect(g.left).toBe(1);
    expect(g.party().message!.text).toBe('Mosslet likes you more.');
    g.step('a');
    expect(g.party().message!.text).toBe('Its Power is as low as it gets.');
  });

  it('neither can change: no effect, the berry stays', () => {
    const g = use(0, 255);
    expect(g.left).toBe(2);
    expect(g.party().message!.text).toBe('That would do nothing.');
  });
});

describe('learning a move from the menus: its sounds hold the message', () => {
  it('a TM into a free slot: the PC beep on "booted up", the fanfare on the learned line', () => {
    const g = open(stateWith({ tmhms: [{ item: f('ITEM_LESSON_DIG'), count: 1 }] }));
    g.tap('pocket:3', 'row:0');
    g.started();
    g.tap('menu:0');
    expect(g.started()).toEqual([1500, 1549]);
    expect(g.bag().message).toEqual({ text: 'Opened a lesson.', waiting: false });
    g.step('a');
    expect(g.bag().message!.text).toBe('Opened a lesson.');
    g.wait(20);
    expect(g.bag().message!.waiting).toBe(true);
    g.step('a');
    g.step('a');
    g.tap('yes');
    g.started();
    g.tap('slot:0');
    expect(g.started()).toContain(1155);
    expect(g.party().message).toMatchObject({ waiting: false });
    g.step('b');
    expect(g.party().app).toBe('party');
    g.wait(40);
    g.step('a');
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
    g.started();
    g.step('a');
    expect(g.started()).toContain(1510);
    until('Then...');
    g.started();
    g.step('a');
    expect(g.started()).toEqual([1500, 1155]);
  });
});
