/**
 * A mod's items that run the mod's own script (`Item.useLabel`, contracts 0.94.0) end to end on the fixture, with the
 * real world, script runner and menus: used from the bag and with Y, refused by the game's rules in its words, taken
 * away when the record says so, off Y with the last one, the same in a replay, and what removing the mod asks of a save.
 */
import { describe, expect, it } from 'vitest';
import type { Button, Id } from '@opensinnoh/core';
import type { BagView, GameState, StartMenuView } from '@opensinnoh/contracts';
import { createGame, gameDriver, PackMismatchError, runReplay, saveToJson, type Game } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { readPack } from '../../packages/game/test/packs.ts';
import { BELL, CRACKER, ITEM_MOD, itemMod, POPS, RINGS } from '../fixtures/item-mod.ts';

const start = (mod = true): Game => createGame({ packs: mod ? [readPack('fixture'), itemMod()] : [readPack('fixture')], createWorld, createScriptRunner, createApp, seed: 1, now: () => '1970-01-01T00:00:00.000Z' });

/** On the town's idle field with a Bell and two Crackers. */
function town(edit: (s: GameState) => void = () => {}): Game {
  const g = start();
  for (let i = 0; i < 600 && !g.canSave(); i++) press(g, 'a');
  const s = g.save();
  Object.assign(s.state.player, { zone: 'fixture:TOWN', x: 20, z: 25 });
  s.state.objects = [];
  s.state.bag.key_items!.push({ item: BELL as Id, count: 1 });
  s.state.bag.items!.push({ item: CRACKER as Id, count: 2 });
  edit(s.state);
  g.load(s, 'arrival');
  for (let i = 0; i < 600 && !g.canSave(); i++) g.advance(1);
  expect(g.canSave()).toBe(true);
  return g;
}

const press = (g: Game, b: Button) => {
  g.press(b);
  g.advance(2);
  g.release(b);
  g.advance(2);
};
const tap = (g: Game, id: string) => {
  g.tap(id);
  g.advance(2);
};
/** The message on screen once it has printed. */
const said = (g: Game) => {
  g.advance(90);
  return g.scripts.view().message?.text;
};
const variable = (g: Game, id: string) => g.state.vars[id as Id] ?? 0;
/** Reads the message on screen to its end; the field is idle again. */
const dismiss = (g: Game) => {
  for (let i = 0; i < 40 && !g.canSave(); i++) press(g, 'a');
  expect(g.canSave()).toBe(true);
};
/** USE from the bag: the start menu, BAG, the item's pocket, its row and the first entry. */
function useFromBag(g: Game, pocket: number): void {
  press(g, 'x');
  tap(g, `entry:${(g.app() as StartMenuView).entries.findIndex((e) => e.id === 'bag')}`);
  tap(g, `pocket:${pocket}`);
  tap(g, 'row:0');
  if (!(g.app() as BagView).menu) press(g, 'a');
  expect((g.app() as BagView).menu!.entries[0]).toEqual({ label: 'USE' });
  press(g, 'a');
}
const pocketOf = (g: Game, name: string) => Object.keys(g.state.bag).indexOf(name);

describe("a mod's item with a script of its own", () => {
  it('runs it from the bag, after the bag and the menu closed, and stays', () => {
    const g = town();
    useFromBag(g, pocketOf(g, 'key_items'));
    expect(g.app()).toBeNull();
    expect(said(g)).toBe('The bell rings clear.');
    dismiss(g);
    expect(variable(g, RINGS)).toBe(1);
    expect(g.state.bag.key_items).toContainEqual({ item: BELL, count: 1 });
  });

  it('runs it with Y once registered', () => {
    const g = town((s) => (s.registeredItem = BELL as Id));
    press(g, 'y');
    expect(said(g)).toBe('The bell rings clear.');
    dismiss(g);
    press(g, 'y');
    dismiss(g);
    expect(variable(g, RINGS)).toBe(2);
    expect(g.state.registeredItem).toBe(BELL);
  });

  it('with useConsumes each use takes one, and the last one is off Y and the item wheel', () => {
    const g = town((s) => Object.assign(s, { registeredItem: CRACKER, registeredWheel: [BELL, CRACKER] }));
    press(g, 'y');
    expect(said(g)).toBe('The cracker pops!');
    dismiss(g);
    expect(g.state.bag.items).toEqual([{ item: CRACKER, count: 1 }]);
    expect(g.state.registeredItem).toBe(CRACKER);
    useFromBag(g, pocketOf(g, 'items'));
    dismiss(g);
    expect([variable(g, POPS), g.state.bag.items]).toEqual([2, []]);
    expect([g.state.registeredItem, g.state.registeredWheel]).toEqual([BELL, [BELL]]);
  });

  it("is refused while surfing, on the Bicycle and with a walking partner, in the game's words, and takes nothing", () => {
    for (const [edit, line] of [
      [(s: GameState) => (s.playerState = 'surf'), /this is not\nthe time for that/],
      [(s: GameState) => (s.playerState = 'cycle'), /this is not\nthe time for that/],
      [(s: GameState) => (s.hasPartner = true), /^Not while someone/],
    ] as const) {
      const g = town((s) => (s.registeredItem = CRACKER as Id));
      edit(g.state);
      press(g, 'y');
      expect(said(g)).toMatch(line);
      dismiss(g);
      // From the bag it is refused in the bag, which stays open.
      useFromBag(g, pocketOf(g, 'items'));
      expect(g.app()).toMatchObject({ app: 'bag' });
      expect((g.app() as BagView).message).toBeTruthy();
      expect([variable(g, POPS), g.state.bag.items![0]!.count]).toEqual([0, 2]);
    }
  });

  it('plays the same in a replay, with a save round trip', async () => {
    const g = start();
    const replay = `warp fixture:TOWN 20 25 up\ngive item ${CRACKER} 2\nset state registeredItem "${CRACKER}"\nuntil idle\n+1 press y\n+1 release y\nuntil message\n+0 assert text ${ITEM_MOD}:Text_Popped 0\nadvance text 600\nuntil idle\n+0 assert state bag.items[0].count 1\n+0 reload\nuntil idle\n+1 press y\n+1 release y\nadvance text 600\nuntil idle\n+0 assert var ${POPS} 2\n+0 assert state registeredItem null\n`;
    const r = await runReplay(gameDriver(g), replay, { registries: g.registries, seed: 1, name: 'cracker.replay' });
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: true, determinism: 'identical' });
  });
});

describe('removing the mod', () => {
  const without = (edit: (s: GameState) => void) => {
    const g = town((s) => {
      s.bag.key_items = s.bag.key_items!.filter((i) => i.item !== BELL);
      s.bag.items = [];
      edit(s);
    });
    const plain = start(false);
    return { plain, load: () => plain.load(JSON.parse(saveToJson(g.save()))) };
  };

  it('is refused while its item is in the bag, registered or on the item wheel', () => {
    const uses = (edit: (s: GameState) => void) => {
      try {
        without(edit).load();
      } catch (e) {
        if (e instanceof PackMismatchError) return e.uses;
        throw e;
      }
      return [];
    };
    const held = (s: GameState) => void s.bag.key_items!.push({ item: BELL as Id, count: 1 });
    expect(uses(held)).toEqual([expect.stringContaining(BELL)]);
    expect(uses((s) => (held(s), (s.registeredItem = BELL as Id)))).toHaveLength(2);
    expect(uses((s) => (held(s), (s.registeredWheel = [BELL as Id])))).toHaveLength(2);
  });

  it('goes once the item has left the bag, registered or not: its vars are put away', () => {
    const { plain, load } = without((s) => {
      s.registeredItem = CRACKER as Id;
      s.registeredWheel = [CRACKER as Id];
      s.vars[POPS as Id] = 2;
    });
    expect(load()).toMatchObject({ removed: [`${ITEM_MOD}@1.0.0`], dropped: 0 });
    expect(plain.state.registeredItem).toBeNull();
  });
});
