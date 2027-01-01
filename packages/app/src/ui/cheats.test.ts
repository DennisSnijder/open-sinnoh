/** The Cheats page and its item picker in the Options screen, over the fixture pack's game: what each row does to the save. */
import { describe, expect, it } from 'vitest';
import type { Button, Id } from '@opensinnoh/core';
import { DEFAULT_CLOCK } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, itemCount, setupPokemon, type AppHost, type AppRequest, type GameState, type OptionsView } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { readPack } from '../../../game/test/packs.ts';
import { controls } from '../input.ts';
import { S } from '../strings/index.ts';
import { cheatNames } from './cheats.ts';
import { OptionsScreen } from './options-screen.ts';
import type { AppSettings, DataActions } from './settings.ts';

controls.physical = true;
const thing = { ...readPack('fixture').registries.items!.find((i) => i.id === 'fixture:ITEM_TONIC')!, id: 'a-mod:ITEM_THING' as Id, name: 'Thing', sourceIndex: undefined };
delete (thing as { sourceIndex?: number }).sourceIndex;
const mod = { manifest: { id: 'a-mod', name: 'A mod', version: '1.0.0', engine: '^1.0.0', dependencies: { fixture: '*' }, loadAfter: [] }, registries: { items: [thing] }, scripts: { labels: {} }, patches: [], remove: [], provenance: 'original' } as never;
const { registries: plain, loaded } = loadGamePacks([readPack('fixture'), mod]);
// With places to fly to and the flags of the Safari Game and Pal Park, which "Last Pokémon Center" goes by.
const flags = [2407, 2425].map((sourceIndex) => [`fixture:FLAG_${sourceIndex}` as Id, { id: `fixture:FLAG_${sourceIndex}` as Id, sourceIndex, initial: false, scope: 'saved' as const }] as const);
const registries = { ...plain, flags: new Map([...plain.flags, ...flags]), newGame: new Map([...plain.newGame].map(([k, r]) => [k, { ...r, flyDestinations: [] }])) } as typeof plain;
const id = (s: string) => `fixture:${s}` as Id;

/** The game's Options app with its DOM screen before it, as the page runs them; `press`, `tap` are the player's. */
function page({ saved = true, room = true, edit = () => {} }: { saved?: boolean; room?: boolean; edit?: (s: GameState) => void } = {}) {
  const state = newGameState([...registries.newGame.values()][0]!, registries, loaded.order, 1);
  state.party = [setupPokemon(state, registries, 0, id('SPECIES_EMBERKIT'), 20, [])];
  state.money = 500;
  edit(state);
  const device = { ...DEFAULT_DEVICE_OPTIONS };
  const calls: string[] = [];
  const host: AppHost = { options: () => device, setOption: (k, v) => void (device[k] = v), save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK, lastCenterCheck: () => null, goToLastCenter: () => void calls.push('center') };
  const app = createApp({ app: 'start-menu' } as AppRequest, { registries, state, host, log: { stub: () => {} } });
  const entries = (app.view() as { entries: { id: string }[] }).entries;
  app.step({ held: [], pressed: [], touch: null, tap: `entry:${entries.findIndex((e) => e.id === 'options')}` });
  const data = { exportSave: async () => (calls.push('backup'), ''), earlier: [], mods: { list: () => [], atTitle: false, folders: false } } as unknown as DataActions;
  const none = { audio: null, zoom: null, renderScale: null, visuals: null, heartGold: () => false, speed: null, reports: null, links: null, phone: null, install: null, update: null, fullscreen: null, photo: null };
  let inWall = false;
  const settings = (): AppSettings => ({ ...none, data, cheats: { state: () => state, registries: () => registries, inWall: () => inWall, lastSave: async () => saved, keepSave: async () => (calls.push('keep'), room) } }) as AppSettings;
  const taps: string[] = [];
  const screen = new OptionsScreen({ where: 'game', settings, tap: (t) => void taps.push(t), buttonMode: () => 0 });
  const view = () => (app.view()?.app === 'options' ? (app.view() as OptionsView) : null);
  const frame = (pressed: Button[], tap?: string) => app.step(screen.input({ held: pressed, pressed, touch: null, ...(tap ? { tap } : {}) }, view()));
  /** Ticks until nothing is on its way (an action's work is a promise). */
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((done) => setTimeout(done));
      frame([], taps.shift());
    }
  };
  const tap = async (t: string) => (frame([], t), settle());
  const press = async (...bs: Button[]) => {
    for (const b of bs) {
      frame([b]);
      frame([]);
      await settle();
    }
  };
  return { state, calls, screen, view, tap, press, settle, raw: frame, taps, status: () => (screen as unknown as { status: string }).status, sub: () => (screen as unknown as { sub: string | null }).sub, said: () => (screen as unknown as { picker: { said: string } }).picker.said, wall: (on: boolean) => (inWall = on) };
}
async function opened(o: Parameters<typeof page>[0] = {}) {
  const p = page(o);
  await p.tap('settings:page:0');
  await p.tap('settings:value:cheats:0');
  expect(p.sub()).toBe('cheats');
  return p;
}
const on = (s: GameState) => void (s.cheats = { on: true, since: '2009-03-22' });

describe('turning cheats on', () => {
  it('the first time asks: closed again nothing has changed; with a backup the file is given and a copy kept', async () => {
    const p = await opened();
    await p.press('a');
    await p.press('b');
    expect([p.sub(), p.calls, 'cheats' in p.state]).toEqual(['cheats', [], false]);
    await p.press('a');
    await p.tap('settings:choose:0');
    expect(p.calls).toEqual(['backup', 'keep']);
    expect(p.state.cheats).toMatchObject({ on: true });
    expect(p.status()).toBe(S.cheats.startedBackup);
  });
  it('"Turn on only" keeps a copy as well, and says when there was no room for it', async () => {
    const p = await opened();
    await p.press('a');
    await p.tap('settings:choose:1');
    expect([p.calls, p.status()]).toEqual([['keep'], S.cheats.startedKept]);
    const full = await opened({ room: false });
    await full.press('a');
    await full.tap('settings:choose:1');
    expect([full.state.cheats?.on, full.status()]).toEqual([true, S.cheats.startedNoRoom]);
  });
  it('never saved: there is nothing to back up, and the only way on is on', async () => {
    const p = await opened({ saved: false });
    await p.press('a');
    await p.tap('settings:choose:0');
    expect([p.calls, p.state.cheats?.on, p.status()]).toEqual([[], true, S.cheats.started]);
  });
  it('off and on again asks nothing, and who is in a wall is told the way out', async () => {
    const p = await opened({ edit: on });
    p.wall(true);
    await p.press('a');
    expect([p.state.cheats!.on, p.status()]).toEqual([false, S.cheats.inWall]);
    await p.press('a');
    expect([p.state.cheats!.on, p.calls]).toEqual([true, []]);
  });
});

describe('the rows', () => {
  it('do nothing while the main switch is off', async () => {
    const p = await opened();
    for (const row of ['walls', 'noWild', 'catch', 'shiny', 'heal', 'money', 'items', 'center']) await p.tap(`settings:value:cheat/${row}:0`);
    await p.tap('settings:value:cheat/exp:2');
    expect(['cheats' in p.state, p.state.money, p.calls, p.sub()]).toEqual([false, 500, [], 'cheats']);
  });
  it('each changes its own', async () => {
    const p = await opened({ edit: (s) => (on(s), void (s.party[0]!.hp = 1)) });
    for (const row of ['walls', 'noWild', 'catch', 'shiny']) await p.tap(`settings:value:cheat/${row}:0`);
    await p.tap('settings:value:cheat/exp:2');
    expect(p.state.cheats).toEqual({ on: true, since: '2009-03-22', walls: true, noWild: true, catch: true, shiny: true, exp: 4 });
    expect(cheatNames(p.state)).toEqual([S.cheats.walls, S.cheats.noWild, S.cheats.catch, S.cheats.shiny, S.cheats.expTimes(4)]);
    await p.tap('settings:value:cheat/walls:1');
    await p.tap('settings:value:cheat/exp:0');
    expect(p.state.cheats).toEqual({ on: true, since: '2009-03-22', noWild: true, catch: true, shiny: true });
    await p.tap('settings:value:cheat/heal:0');
    expect(p.state.party[0]!.hp).toBe(p.state.party[0]!.stats.hp);
    await p.tap('settings:value:cheat/money:0');
    await p.tap('settings:choose:1');
    expect([p.state.money, p.status()]).toEqual([100_500, S.cheats.moneyNow('100,500')]);
    await p.tap('settings:value:cheat/money:0');
    await p.tap('settings:choose:2');
    expect(p.state.money).toBe(999_999);
    await p.tap('settings:value:cheat/money:0');
    expect(p.status()).toBe(S.cheats.moneyFull);
  });
  it('Last Pokémon Center asks first, on the safe answer', async () => {
    const p = await opened({ edit: on });
    await p.tap('settings:value:cheat/center:0');
    expect(p.screen.key(p.view()!)).toContain(S.cheats.centerAsk.title);
    await p.press('a');
    expect(p.screen.key(p.view()!)).not.toContain(S.cheats.centerAsk.title);
    expect(p.calls).toEqual([]);
    await p.tap('settings:value:cheat/center:0');
    await p.tap('settings:answer:yes');
    expect(p.calls).toEqual(['center']);
  });
  it('are all muted in the Battle Frontier, and the choices stay', async () => {
    const p = await opened({ edit: (s) => (on(s), void (s.cheats!.walls = true), void (s.player.zone = 'platinum:MAP_HEADER_BATTLE_HALL' as Id)) });
    await p.press('a');
    await p.tap('settings:value:cheat/noWild:0');
    expect(p.state.cheats).toEqual({ on: true, since: '2009-03-22', walls: true });
    expect(cheatNames(p.state)).toEqual([]);
  });
  it('a change reaches the game also in a tick whose button the screen takes', async () => {
    const p = await opened({ edit: on });
    p.raw(['down'], 'cheat:set:walls:1');
    expect(p.state.cheats!.walls).toBe(true);
  });
  it('B goes back a page at a time, to the row that opened it', async () => {
    const p = await opened({ edit: on });
    await p.tap('settings:value:cheat/items:0');
    expect(p.sub()).toBe('items');
    await p.press('b');
    expect([p.sub(), (p.screen as unknown as { row: string }).row]).toEqual(['cheats', 'cheat/items']);
    await p.press('b');
    expect([p.sub(), p.view()?.app, (p.screen as unknown as { row: string }).row]).toEqual([null, 'options', 'cheats']);
    await p.press('b');
    expect(p.view()).toBeNull();
  });
});

describe('Get an item', () => {
  const picker = async (edit: (s: GameState) => void = () => {}) => {
    const p = await opened({ edit: (s) => (on(s), edit(s)) });
    await p.tap('settings:value:cheat/items:0');
    return p;
  };
  /** The name under the cursor. */
  const at = (p: ReturnType<typeof page>) => (p.screen as unknown as { picker: { items(e: unknown): { id: Id }[]; cursor: number } }).picker;
  const items = (p: ReturnType<typeof page>) => at(p).items({ cheats: { registries: () => registries } }).map((i) => i.id);

  it('buttons: L and R turn the pockets, up and down the items, left and right how many, A gets them', async () => {
    const p = await picker();
    // The fixture has none of the popular items: the first pocket is the bag's.
    expect(items(p)[0]).toBe(id('ITEM_LAMP_OIL'));
    await p.press('r');
    expect(items(p)).toContain(id('ITEM_TONIC'));
    await p.press('right', 'a');
    expect(itemCount(p.state, items(p)[0]!)).toBe(5);
    await p.press('down', 'left', 'a');
    expect(itemCount(p.state, items(p)[1]!)).toBe(1);
    await p.press('l', 'left', 'a');
    expect(itemCount(p.state, id('ITEM_LAMP_OIL'))).toBe(1);
  });
  it('has the items of a mod, and never the story\'s or a letter', async () => {
    const p = await picker();
    const all: Id[] = [];
    for (let i = 0; i < 8; i++) {
      all.push(...items(p));
      await p.press('r');
    }
    expect(all).toContain('a-mod:ITEM_THING');
    for (const kept of ['ITEM_TOWN_GUIDE', 'ITEM_TRAIL_BIKE', 'ITEM_LEAF_LETTER']) expect(all).not.toContain(id(kept));
    while (!items(p).includes(thing.id)) await p.press('r');
    await p.tap(`settings:items:item:${items(p).indexOf(thing.id)}`);
    await p.press('a');
    expect(itemCount(p.state, thing.id)).toBe(1);
  });
  it('a pocket without room says how many still fit, and gives none', async () => {
    const p = await picker((s) => void (s.bag.medicine = [{ item: id('ITEM_TONIC'), count: 996 }]));
    await p.press('r');
    await p.tap(`settings:items:item:${items(p).indexOf(id('ITEM_TONIC'))}`);
    await p.tap('settings:items:amount:2');
    await p.press('a');
    expect([itemCount(p.state, id('ITEM_TONIC')), p.said()]).toEqual([996, S.cheats.full(3)]);
    await p.tap('settings:items:amount:0');
    await p.press('a');
    expect([itemCount(p.state, id('ITEM_TONIC')), p.said()]).toEqual([997, S.cheats.got(1, registries.items.get(id('ITEM_TONIC'))!.name)]);
  });
  it('the search is over every pocket, without case and accents', async () => {
    const p = await picker();
    (at(p) as unknown as { query: string }).query = '  toNÍc';
    expect(items(p)).toEqual([id('ITEM_TONIC')]);
    (at(p) as unknown as { query: string }).query = 'nothing of that name';
    expect(items(p)).toEqual([]);
    await p.press('a', 'up', 'down');
    expect(p.said()).toBe('');
  });
});
