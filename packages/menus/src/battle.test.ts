/**
 * The battle bag and party apps on the fixture pack: the battle pockets by `battlePocket`
 * bits, medicine asks for a Pokémon and refuses one it would not help, a ball with no room is refused, and
 * the party refuses the active, fainted and Egg Pokémon; a forced party has no cancel.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, readPackFolder, type Bag, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, HAND_TICKS, setupPokemon, type AppHost, type AppModel, type AppView, type AudioHost, type BagView, type InputFrame, type PartyView, type PokedexEntryView, type SummaryView } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { createApp } from '../../../tests/fixtures/settled.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const pack = readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture');
const { registries, loaded } = loadGamePacks([pack]);
const record = [...registries.newGame.values()][0]!;
const id = (s: string) => `fixture:${s}` as Id;
const state = newGameState(record, registries, loaded.order, 1);
const host: AppHost = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };

function press(app: AppModel, ...buttons: Button[]) {
  let result = null;
  for (const b of buttons) {
    result = app.step({ held: [b], pressed: [b], touch: null }) ?? result;
    result = app.step({ held: [], pressed: [], touch: null }) ?? result;
  }
  return result;
}
const tap = (app: AppModel, t: string) => app.step({ held: [], pressed: [], touch: null, tap: t });

const party = () => {
  const lead = setupPokemon(state, registries, 0, id('SPECIES_MOSSLET'), 10);
  const full = setupPokemon(state, registries, 1, id('SPECIES_EMBERKIT'), 10);
  const fainted = setupPokemon(state, registries, 2, id('SPECIES_DRIPLING'), 10);
  lead.hp = 3;
  fainted.hp = 0;
  return [lead, full, fainted];
};
const bag = (): Bag => ({
  items: [{ item: id('ITEM_LAMP_OIL'), count: 1 }],
  medicine: [{ item: id('ITEM_TONIC'), count: 2 }, { item: id('ITEM_CALM_LEAF'), count: 1 }, { item: id('ITEM_FOCUS_DROPS'), count: 1 }],
  balls: [{ item: id('ITEM_CAPTURE_ORB'), count: 5 }],
  tmhms: [],
  berries: [],
  mail: [],
  battle_items: [{ item: id('ITEM_SPARK_CHARM'), count: 1 }],
  key_items: [],
});

describe('battle bag (bag-select)', () => {
  const open = (o: { noRoomForBall?: boolean; noEffect?: Id[] } = {}) =>
    createApp({ app: 'bag-select', mode: 'battle', party: party(), active: 0, bag: bag(), noRoomForBall: o.noRoomForBall ?? false, noEffect: o.noEffect ?? [] }, { registries, state, log: { stub: () => {} }, host });

  it('the catching lesson: no input counts; the hand presses the ball pocket, the ball and USE, and the ball comes back', () => {
    const { tick } = state;
    const own: Bag = { balls: [{ item: id('ITEM_CAPTURE_ORB'), count: 20 }] };
    const app = createApp({ app: 'bag-select', mode: 'battle', party: party(), active: 0, bag: own, noRoomForBall: false, noEffect: [], lesson: true }, { registries, state, log: { stub: () => {} }, host });
    const seen: string[] = [];
    let result = null;
    for (let n = 1; !result; n++) {
      state.tick++;
      const v = app.view() as BagView;
      const age = state.tick - v.hand!.from;
      if (age === 1) seen.push(`${v.hand!.on} at ${n}: pocket ${v.pocket}, ${v.rows.map((r) => r.label).join()}, ${v.menu?.entries.map((e) => e.label).join() ?? 'no menu'}`);
      expect(age).toBeLessThan(HAND_TICKS.gone);
      result = app.step({ held: ['b'], pressed: ['b'], touch: null, tap: 'cancel' });
    }
    state.tick = tick;
    expect(seen).toEqual(['pocket:2 at 1: pocket 0, , no menu', 'row:0 at 41: pocket 2, Capture Orb, no menu', 'menu:0 at 81: pocket 2, Capture Orb, USE,BACK']);
    expect(result).toEqual({ app: 'bag-select', item: id('ITEM_CAPTURE_ORB'), target: null });
    // The player's own battle bag still opens where it was left.
    expect((open().view() as BagView).pocket).toBe(0);
  });

  it('a healthy Pokémon that is confused in battle takes a cure for it; the others and an unconfused one do not', () => {
    const drops = { ...registries.items.get(id('ITEM_CALM_LEAF'))!, partyUse: { ...registries.items.get(id('ITEM_CALM_LEAF'))!.partyUse!, flags: ['healPoison', 'healConfusion'] } };
    const reg = { ...registries, items: new Map([...registries.items, [drops.id, drops]]) } as typeof registries;
    const pick = (slot: number, conditions?: { slot: number; has: ('confusion' | 'attract')[] }[]) => {
      const app = createApp({ app: 'bag-select', mode: 'battle', party: party(), active: 0, bag: { medicine: [{ item: drops.id, count: 1 }] }, noRoomForBall: false, noEffect: [], ...(conditions ? { conditions } : {}) }, { registries: reg, state, log: { stub: () => {} }, host });
      tap(app, 'pocket:1');
      tap(app, 'row:0');
      tap(app, 'menu:0');
      return tap(app, `slot:${slot}`);
    };
    expect(pick(0, [{ slot: 0, has: ['confusion'] }])).toEqual({ app: 'bag-select', item: drops.id, target: 0 });
    expect(pick(1, [{ slot: 0, has: ['confusion'] }])).toBeNull();
    expect(pick(0, [{ slot: 0, has: ['attract'] }])).toBeNull();
    expect(pick(0)).toBeNull();
  });

  it('a one-move PP item asks "Restore which move?" over the Pokémon\'s moves; a full move is refused; the pick closes with the move', () => {
    const p = party();
    p[0]!.pp = p[0]!.pp.map((x, i) => (i === 0 ? x : 0));
    const app = createApp({ app: 'bag-select', mode: 'battle', party: p, active: 0, bag: bag(), noRoomForBall: false, noEffect: [] }, { registries, state, log: { stub: () => {} }, host });
    tap(app, 'pocket:0');
    tap(app, 'row:1');
    expect(tap(app, 'slot:0')).toBeNull();
    const v = app.view() as PartyView;
    expect(v.prompt).toMatch(/^Refill which\sskill\?/);
    expect(v.menu!.entries.map((e) => e.label).slice(0, -1)).toEqual(p[0]!.moves.map((m) => registries.moves.get(m)!.name));
    expect(v.menu!.entries[1]!.right).toMatch(/^0\//);
    // The first move's PP is full: refused, and the press after it goes back to the bag (decomp TASK_STATE_EXIT).
    expect(tap(app, 'menu:0')).toBeNull();
    expect((app.view() as PartyView).message?.text).toBe('That would do nothing.');
    press(app, 'a');
    expect(app.view().app).toBe('bag');
    tap(app, 'row:1');
    tap(app, 'slot:0');
    press(app, 'down');
    expect(press(app, 'a')).toEqual({ app: 'bag-select', item: id('ITEM_FOCUS_DROPS'), target: 0, move: 1 });
  });

  it('groups the bag into the four battle pockets; field items are not there', () => {
    const app = open();
    const v = app.view() as BagView;
    expect(v).toMatchObject({ app: 'bag', mode: 'battle', pocket: 0, pockets: ['TONICS & DRAUGHTS', 'CURES & SALVES', 'ORBS', 'BOUT ITEMS'] });
    expect(v.rows.map((r) => r.item)).toEqual([id('ITEM_TONIC'), id('ITEM_FOCUS_DROPS')]);
    press(app, 'right');
    expect((app.view() as BagView).rows.map((r) => r.item)).toEqual([id('ITEM_CALM_LEAF')]);
    tap(app, 'pocket:2');
    expect((app.view() as BagView).rows.map((r) => r.label)).toEqual(['Capture Orb']);
    tap(app, 'pocket:3');
    expect((app.view() as BagView).rows.map((r) => r.label)).toEqual(['Spark Charm']);
  });

  it('opens the first time on a pocket with something in it, and from then on where it was left', () => {
    const own = { ...state };
    const at = (b: Bag) => createApp({ app: 'bag-select', mode: 'battle', party: party(), active: 0, bag: b, noRoomForBall: false, noEffect: [] }, { registries, state: own, log: { stub: () => {} }, host });
    const balls: Bag = { poke_balls: [{ item: id('ITEM_CAPTURE_ORB'), count: 5 }] };
    // Nothing for a battle yet: the first pocket, and the next opening still looks.
    expect(at({}).view()).toMatchObject({ pocket: 0 });
    const app = at(balls);
    expect(app.view()).toMatchObject({ pocket: 2, rows: [{ item: id('ITEM_CAPTURE_ORB') }] });
    tap(app, 'pocket:1');
    expect(at(balls).view()).toMatchObject({ pocket: 1, rows: [] });
  });

  it('a medicine asks for a Pokémon; one it would not help is refused and the bag comes back; the pick closes with item and target', () => {
    const app = open();
    tap(app, 'pocket:0');
    tap(app, 'row:0');
    const v = app.view() as PartyView;
    expect(v).toMatchObject({ app: 'party', mode: 'battle', prompt: 'Give it to whom?' });
    expect(tap(app, 'slot:1')).toBeNull();
    expect((app.view() as PartyView).message?.text).toBe('That would do nothing.');
    // A press ends the refusal and goes back to the bag (decomp BattlePartyTask_UseItem: no selection, TASK_STATE_EXIT).
    press(app, 'a');
    expect(app.view().app).toBe('bag');
    tap(app, 'row:0');
    expect(tap(app, 'slot:2')).toBeNull();
    expect((app.view() as PartyView).message?.text).toBe('That would do nothing.');
    // B and a tap end it the same way; B on the party itself also goes back.
    press(app, 'b');
    expect(app.view().app).toBe('bag');
    tap(app, 'row:0');
    expect(tap(app, 'slot:1')).toBeNull();
    tap(app, 'next');
    expect(app.view().app).toBe('bag');
    tap(app, 'row:0');
    press(app, 'b');
    expect(app.view().app).toBe('bag');
    tap(app, 'row:0');
    expect(tap(app, 'slot:0')).toEqual({ app: 'bag-select', item: id('ITEM_TONIC'), target: 0 });
  });

  it('balls and battle items close at once, unless refused; cancel returns no item', () => {
    tap(open(), 'pocket:2');
    let app = open();
    tap(app, 'pocket:2');
    expect(tap(app, 'row:0')).toEqual({ app: 'bag-select', item: id('ITEM_CAPTURE_ORB'), target: null });
    app = open({ noRoomForBall: true });
    tap(app, 'pocket:2');
    expect(tap(app, 'row:0')).toBeNull();
    expect((app.view() as BagView).message?.text).toBe('The archive is full!');
    app = open({ noEffect: [id('ITEM_SPARK_CHARM')] });
    tap(app, 'pocket:3');
    expect(tap(app, 'row:0')).toBeNull();
    expect((app.view() as BagView).message?.text).toBe('That will not help now!');
    expect(press(app, 'b', 'b')).toEqual({ app: 'bag-select', item: null, target: null });
  });

  it('refuses a ball at a wild Pokémon out of sight (a ball in noEffect)', () => {
    const app = open({ noEffect: [id('ITEM_CAPTURE_ORB')] });
    tap(app, 'pocket:2');
    expect(tap(app, 'row:0')).toBeNull();
    expect((app.view() as BagView).message?.text).toBe('Nothing there to throw at!');
  });

  it('refuses a ball while two wild Pokémon stand (bag-select twoWild), medicine still works', () => {
    const app = createApp({ app: 'bag-select', mode: 'battle', party: party(), active: 0, bag: bag(), noRoomForBall: true, noEffect: [], twoWild: true }, { registries, state, log: { stub: () => {} }, host });
    tap(app, 'pocket:2');
    expect(tap(app, 'row:0')).toBeNull();
    expect((app.view() as BagView).message?.text).toBe('Two stand there: no clear\nthrow!');
    tap(app, 'next');
    tap(app, 'pocket:0');
    tap(app, 'row:0');
    expect(tap(app, 'slot:0')).toEqual({ app: 'bag-select', item: id('ITEM_TONIC'), target: 0 });
  });
});

describe('battle party (party-select)', () => {
  const open = (forced: boolean) => createApp({ app: 'party-select', mode: 'battle', party: party(), active: 0, forced }, { registries, state, log: { stub: () => {} }, host });
  /** Picks a Pokémon, then SHIFT. */
  const shift = (app: AppModel, slot: number) => {
    expect(tap(app, `slot:${slot}`)).toBeNull();
    return tap(app, 'menu:0');
  };

  it('refuses the active and the fainted Pokémon with the DS messages, sends in another', () => {
    const app = open(false);
    expect(app.view()).toMatchObject({ app: 'party', mode: 'battle', prompt: 'Who goes in?', cancel: 'BACK', cursor: 0 });
    // A Pokémon's own menu first; its SHIFT is refused in the two-line message window.
    expect(tap(app, 'slot:0')).toBeNull();
    expect((app.view() as PartyView).menu!.entries.map((e) => e.label)).toEqual(['GO IN', 'DETAILS', 'SKILLS', 'BACK']);
    expect(press(app, 'a')).toBeNull();
    // The refusal is in the two-line message window over the prompt, which stays the pick's prompt.
    expect(app.view()).toMatchObject({ prompt: 'Who goes in?', message: { text: 'Mosslet is out\nalready!', waiting: false } });
    // A, B or a tap clears it and does nothing else; directions wait.
    expect(press(app, 'right', 'b')).toBeNull();
    expect((app.view() as PartyView)).toMatchObject({ message: null, cursor: 0, menu: { cursor: 0 } });
    expect(press(app, 'b')).toBeNull();
    expect((app.view() as PartyView).menu).toBeNull();
    shift(app, 2);
    expect((app.view() as PartyView).message?.text).toBe('Dripling is too\nworn out to go!');
    press(app, 'a', 'b');
    expect(press(app, 'up', 'right', 'a', 'a')).toEqual({ app: 'party-select', slot: 1 });
    expect(press(open(false), 'b')).toEqual({ app: 'party-select', slot: null });
  });

  it('two directions in one tick both move, as the Modern party sends its next row; a button after them is dropped', () => {
    const app = open(false);
    press(app, 'right');
    expect(app.view()).toMatchObject({ cursor: 1 });
    app.step({ held: [], pressed: ['down', 'left', 'a'], touch: null });
    expect(app.view()).toMatchObject({ cursor: 2, menu: null });
  });

  it('SUMMARY and CHECK MOVES read any Pokémon, changing nothing; an Egg has neither', () => {
    const p = party();
    p.push({ ...setupPokemon(state, registries, 3, id('SPECIES_MOSSLET'), 5), isEgg: true });
    const before = JSON.stringify(p);
    const app = createApp({ app: 'party-select', mode: 'battle', party: p, active: 0, forced: true }, { registries, state, log: { stub: () => {} }, host });
    tap(app, 'slot:1');
    tap(app, 'menu:1');
    expect(app.view()).toMatchObject({ app: 'summary', page: 'info', mon: { name: 'Emberkit' }, info: {} });
    expect((app.view() as SummaryView).info.rename).toBeUndefined();
    // Another Pokémon there: its menu is up after B.
    press(app, 'up', 'b');
    expect(app.view()).toMatchObject({ app: 'party', cursor: 0, menu: { cursor: 1 } });
    tap(app, 'menu:2');
    expect(app.view()).toMatchObject({ app: 'summary', page: 'moves', mon: { name: 'Mosslet' } });
    press(app, 'a', 'a', 'down', 'a');
    expect((app.view() as SummaryView).moves).toMatchObject({ cursor: 1 % p[0]!.moves.length, swapping: null });
    press(app, 'b', 'b', 'b');
    shift(app, 3);
    expect((app.view() as PartyView).message).not.toBeNull();
    press(app, 'a');
    tap(app, 'menu:1');
    tap(app, 'menu:2');
    expect(app.view()).toMatchObject({ app: 'party' });
    expect(JSON.stringify(p)).toBe(before);
  });

  it('the summary tells the Pokérus, the markings and the OT\'s gender', () => {
    const p = party();
    Object.assign(p[1]!, { pokerus: 0x12, markings: 0b101, otGender: 'female' });
    Object.assign(p[2]!, { pokerus: 0x10 });
    const app = createApp({ app: 'party-select', mode: 'battle', party: p, active: 0, forced: false }, { registries, state, log: { stub: () => {} }, host });
    tap(app, 'slot:1');
    tap(app, 'menu:1');
    expect((app.view() as SummaryView).mon).toMatchObject({ pokerus: 'infected', markings: 0b101, otGender: 'female' });
    press(app, 'down');
    expect((app.view() as SummaryView).mon).toMatchObject({ pokerus: 'cured', markings: 0 });
    press(app, 'down');
    expect((app.view() as SummaryView).mon.pokerus).toBe('none');
  });

  it('in a double, refuses the other battler\'s Pokémon (in battle) and the first command\'s pick (already selected)', () => {
    const p = [...party(), setupPokemon(state, registries, 3, id('SPECIES_MOSSLET'), 12)];
    const app = createApp({ app: 'party-select', mode: 'battle', party: p, active: 0, forced: false, inBattle: 1, selected: 3 }, { registries, state, log: { stub: () => {} }, host });
    expect(shift(app, 1)).toBeNull();
    expect((app.view() as PartyView).message?.text).toBe('Emberkit is out\nalready!');
    press(app, 'a');
    press(app, 'b');
    expect(shift(app, 3)).toBeNull();
    expect((app.view() as PartyView).message?.text).toBe('Mosslet is picked\nalready!');
    // A forced replacement for battler 2 (its slot `active` fainted): the standing battler 0's Pokémon is in battle.
    const forced = createApp({ app: 'party-select', mode: 'battle', party: p, active: 2, forced: true, inBattle: 0 }, { registries, state, log: { stub: () => {} }, host });
    expect((forced.view() as PartyView).cursor).toBe(2);
    expect(shift(forced, 0)).toBeNull();
    press(forced, 'b', 'b');
    expect(shift(forced, 3)).toEqual({ app: 'party-select', slot: 3 });
  });

  it('a trapped Pokémon can\'t be switched out: any healthy pick is refused naming it, the others keep their own message', () => {
    const app = createApp({ app: 'party-select', mode: 'battle', party: party(), active: 0, forced: false, trapped: true }, { registries, state, log: { stub: () => {} }, host });
    expect(shift(app, 1)).toBeNull();
    expect((app.view() as PartyView).message?.text).toBe('Mosslet is stuck\nwhere it is!');
    press(app, 'a');
    press(app, 'b');
    expect(shift(app, 2)).toBeNull();
    expect((app.view() as PartyView).message?.text).toBe('Dripling is too\nworn out to go!');
    press(app, 'a', 'b');
    expect(tap(app, 'cancel')).toEqual({ app: 'party-select', slot: null });
  });

  it('after a faint it cannot be cancelled', () => {
    const app = open(true);
    expect((app.view() as PartyView).cancel).toBe('');
    expect(press(app, 'b')).toBeNull();
    expect(tap(app, 'cancel')).toBeNull();
    expect(shift(app, 1)).toEqual({ app: 'party-select', slot: 1 });
  });
});

describe('the Pokédex entry after a catch (pokedex-entry)', () => {
  const none: InputFrame = { held: [], pressed: [], touch: null };
  const entry = (v: AppView) => v as PokedexEntryView & { registered: NonNullable<PokedexEntryView['registered']> };

  it('shows the caught species\' info page as caught, whatever the state says, under its own line', () => {
    const app = createApp({ app: 'pokedex-entry', species: id('SPECIES_SKYLET'), form: 0, shiny: true, gender: 'male' }, { registries, state, log: { stub: () => {} }, host });
    const v = entry(app.view());
    expect(v).toMatchObject({ app: 'pokedex', screen: 'entry', species: id('SPECIES_SKYLET'), caught: true, page: 'info', name: 'Skylet', registered: { label: 'A new page in the log.', shiny: true, black: 1, slide: 0, national: false } });
    expect(state.pokedex.caught).not.toContain(id('SPECIES_SKYLET'));
    expect(v.pages.filter((p) => p.enabled).map((p) => p.id)).toEqual(['info']);
  });

  it('comes out of black, cries, takes A only when the cry has ended, then goes black as the picture slides, and closes', () => {
    let crying = 0;
    const heard: unknown[] = [];
    const sound = { playCry: (...a: unknown[]) => void (heard.push(a), (crying = 30)), cryPlaying: () => crying > 0, playSe: (s: Id) => void heard.push(s) } as unknown as AudioHost;
    const app = createApp({ app: 'pokedex-entry', species: id('SPECIES_SKYLET'), form: 0, shiny: false, gender: 'male' }, { registries, state, log: { stub: () => {} }, host: { ...host, sound } });
    for (let t = 0; t < 10; t++) app.step(none);
    expect(entry(app.view()).registered.black).toBe(0);
    expect(heard).toEqual([]);
    app.step(none);
    expect(heard).toEqual([[id('SPECIES_SKYLET'), 0, 'pokedex']]);
    expect(press(app, 'a')).toBeNull();
    expect(entry(app.view()).registered.black).toBe(0);
    crying = 0;
    app.step(none);
    expect(press(app, 'down', 'r', 'left')).toBeNull();
    expect(entry(app.view()).registered).toMatchObject({ black: 0, slide: 0 });
    // The tap's own sound; A is silent.
    expect(tap(app, 'next')).toBeNull();
    expect(heard.slice(1)).toEqual([id('SEQ_SE_BLIP')]);
    const seen: { black: number; slide: number }[] = [];
    let ticks = 0;
    for (let result = null; !result; ticks++) {
      result = app.step(none);
      if (!result) seen.push(entry(app.view()).registered);
      else expect(result).toEqual({ app: 'pokedex-entry' });
    }
    expect(ticks).toBe(21);
    expect(seen[15]).toMatchObject({ black: 1, slide: 0.8 });
    expect(seen.at(-1)).toMatchObject({ black: 1, slide: 1 });
  });
});
