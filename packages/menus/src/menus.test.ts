import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, readPackFolder, REPEAT_DELAY, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, SAVING_TICKS, setupPokemon, type AppHost, type AppModel, type BagView, type GameState, type Item, type MartView, type Move, type PartyView, type SaveView, type SaveWrite, type StartMenuView } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { buy, martStock, maxBuy, maxSell, sell, sellPrice } from '@opensinnoh/services';
import { createApp } from '../../../tests/fixtures/settled.ts';
import { MenuText, moveCursor, plainPages } from './index.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const pack = readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture');
const { registries, loaded } = loadGamePacks([pack]);
const record = [...registries.newGame.values()][0]!;
const id = (s: string) => `fixture:${s}` as Id;

function fresh(): GameState {
  return newGameState(record, registries, loaded.order, 1);
}

function host(saves: GameState[] = [], state?: GameState): AppHost {
  const options = { ...DEFAULT_DEVICE_OPTIONS };
  return { options: () => options, setOption: (k, v) => void (options[k] = v), save: () => void saves.push(structuredClone(state!)), fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
}

/** Presses a button for one tick (down, then up). */
function press(app: AppModel, ...buttons: Button[]) {
  let result = null;
  for (const b of buttons) {
    result = app.step({ held: [b], pressed: [b], touch: null }) ?? result;
    result = app.step({ held: [], pressed: [], touch: null }) ?? result;
  }
  return result;
}
/** The rest of a save's wait, once "saving" is printed. */
const saved = (app: AppModel) => {
  for (let i = 0; i < SAVING_TICKS; i++) app.step({ held: [], pressed: [], touch: null });
};
const tap = (app: AppModel, t: string) => app.step({ held: [], pressed: [], touch: null, tap: t });

describe('mart rules (services; decomp shop_menu.c, bag sell mode)', () => {
  const mart = registries.marts.get(id('MART_COMMON'))!;
  it('the common stock grows with badges (minBadges)', () => {
    expect(martStock(mart, 0)).toEqual([id('ITEM_CAPTURE_ORB'), id('ITEM_TONIC')]);
    expect(martStock(mart, 1)).toEqual([id('ITEM_CAPTURE_ORB'), id('ITEM_TONIC'), id('ITEM_LAMP_OIL')]);
  });

  it('buys at price × count, refuses without money, adds the bonus ball for 10 balls, counts purchases', () => {
    const s = fresh();
    s.money = 2100;
    expect(maxBuy(s, registries, id('ITEM_CAPTURE_ORB'))).toBe(10);
    expect(buy(s, registries, id('ITEM_CAPTURE_ORB'), 11, null)).toEqual({ ok: false, reason: 'money' });
    expect(buy(s, registries, id('ITEM_CAPTURE_ORB'), 10, id('VAR_SCENE'))).toEqual({ ok: true, premierBall: true });
    expect(s.money).toBe(100);
    expect(s.bag.balls).toEqual([
      { item: id('ITEM_CAPTURE_ORB'), count: 10 },
      { item: id('ITEM_BONUS_ORB'), count: 1 },
    ]);
    expect(s.vars[id('VAR_SCENE')]).toBe(1);
    expect(s.records.counts['50']).toBe(1); // RECORD_UNK_050: the bonus ball
    s.money = 30000;
    expect(maxBuy(s, registries, id('ITEM_CAPTURE_ORB'))).toBe(99);
    const spent = () => s.records.counts?.['35'] ?? 0; // RECORD_MONEY_SPENT (Shop_ConfirmItemPurchase)
    const [money, before] = [s.money, spent()];
    expect(buy(s, registries, id('ITEM_TONIC'), 9, null)).toEqual({ ok: true, premierBall: false });
    expect(spent() - before).toBe(money - s.money);
  });

  it('sells for half, at most 99 at once; key items are refused', () => {
    const s = fresh();
    s.bag.items = [{ item: id('ITEM_LAMP_OIL'), count: 150 }];
    expect(sellPrice(registries, id('ITEM_LAMP_OIL'))).toBe(50);
    expect(maxSell(s, id('ITEM_LAMP_OIL'))).toBe(99);
    sell(s, registries, id('ITEM_LAMP_OIL'), 99);
    expect(s.money).toBe(3000 + 99 * 50);
    expect(s.bag.items).toEqual([{ item: id('ITEM_LAMP_OIL'), count: 51 }]);
    s.bag.key_items = [{ item: id('ITEM_TOWN_GUIDE'), count: 1 }];
    expect(() => sell(s, registries, id('ITEM_TOWN_GUIDE'), 1)).toThrow(/cannot be sold/);
  });
});

describe('mart app (headless model)', () => {
  const open = (s: GameState) => createApp({ app: 'mart', mart: id('MART_COMMON'), countVar: null, greeting: 'Hi!' }, { registries, state: s, log: { stub: () => {} }, host: host() });
  const view = (a: AppModel) => a.view() as MartView;

  it('buys with the quantity window (up/down wrap, right/left ±10) and closes with SEE YA!', () => {
    const s = fresh();
    const app = open(s);
    expect(view(app)).toMatchObject({ mode: 'menu', menuCursor: 0, message: { text: 'Hi!', waiting: false } });
    press(app, 'a');
    expect(view(app).rows.map((r) => r.label)).toEqual(['Capture Orb', 'Tonic']);
    expect(view(app).item).toMatchObject({ id: id('ITEM_CAPTURE_ORB'), description: 'A glass orb that holds a\nwild companion.' });
    press(app, 'a');
    expect(view(app).quantity).toEqual({ count: 'x01', total: '200c', inBag: 'Carried: 0' });
    press(app, 'down');
    expect(view(app).quantity!.count).toBe('x15');
    press(app, 'left', 'left');
    expect(view(app).quantity!.count).toBe('x01');
    press(app, 'right', 'up', 'up');
    expect(view(app).quantity!.count).toBe('x13');
    press(app, 'down', 'down', 'down', 'a');
    expect(view(app).yesNo).toMatchObject({ cursor: 0 });
    expect(view(app).message!.text).toBe('Capture Orb, 10 of them.\nThat comes to 2000c. Fine?');
    press(app, 'a');
    // The clerk goes on to where the item went.
    expect(view(app).message).toEqual({ text: 'There you go!', waiting: true, arrow: true });
    // Money and item change hands as the text ends.
    expect(s.money).toBe(3000);
    press(app, 'a');
    expect(s.money).toBe(1000);
    expect(view(app).message!.text).toBe('You stowed the Capture Orbs\nin the ORBS pouch.');
    press(app, 'a');
    expect(view(app).message!.text).toBe('Take a Bonus Orb\nwith that, too.');
    press(app, 'a', 'b');
    expect(view(app)).toMatchObject({ mode: 'menu', message: { text: 'Anything else\nfor you today?' } });
    press(app, 'down', 'down', 'a');
    expect(view(app)).toMatchObject({ mode: 'exit', message: { text: 'Thanks, see you soon!', waiting: true } });
    expect(press(app, 'a')).toEqual({ app: 'mart', bought: 2, sold: 0 });
  });

  it('the clerk names the pocket with its picture, where the base has those names (bank 396)', () => {
    const pictured = { ...registries, texts: new Map([...registries.texts, [id('pl_msg_00000396_00002'), { id: id('pl_msg_00000396_00002'), text: '{color 2}#{color 0}ORBS' }]]) } as unknown as typeof registries;
    const text = new MenuText(pictured);
    expect(text.pocketMarkup('balls')).toBe('{color 2}#{color 0}ORBS');
    expect(text.pocketMarkup('items')).toBe('GEAR');
  });

  it('lists a TM by its move beside its number, for sale and in the bag (Shop_MenuPrintCallback)', () => {
    const s = fresh();
    const tm = { ...registries.items.get(id('ITEM_LESSON_DIG'))!, id: id('ITEM_TM07') };
    const mart = { ...registries.marts.get(id('MART_COMMON'))!, id: id('MART_LESSONS'), items: [{ item: tm.id, minBadges: 0 }, { item: id('ITEM_TONIC'), minBadges: 0 }] };
    const more = { ...registries, items: new Map([...registries.items, [tm.id, tm]]), marts: new Map([[mart.id, mart]]) } as unknown as typeof registries;
    s.bag.tmhms = [{ item: tm.id, count: 2 }];
    const at = (start: 'buy' | 'sell') => {
      const app = createApp({ app: 'mart', mart: mart.id, countVar: null, greeting: null, start }, { registries: more, state: s, log: { stub: () => {} }, host: host() });
      for (let i = 0; i < 20; i++) app.step({ held: [], pressed: [], touch: null });
      return app;
    };
    const numbered = { kind: 'tm', number: '07', name: 'Dig Paw' };
    expect(view(at('buy')).rows.map((r) => r.numbered)).toEqual([numbered, undefined]);
    const selling = at('sell');
    tap(selling, 'pocket:3');
    expect(view(selling).rows).toMatchObject([{ numbered, right: 'x2' }]);
  });

  it('slides the field camera right before the BUY list and back after it (shop_menu.c Shop_MoveCamera)', () => {
    const camera = (facing: 'up' | 'left') => {
      const s = fresh();
      s.player.facing = facing;
      const xs: number[] = [];
      const app = createApp({ app: 'mart', mart: id('MART_COMMON'), countVar: null, greeting: 'Hi!' }, { registries, state: s, log: { stub: () => {} }, host: { ...host(), shopCamera: (x) => void xs.push(x) } });
      const idle = (n: number) => {
        for (let i = 0; i < n; i++) app.step({ held: [], pressed: [], touch: null });
      };
      tap(app, 'menu:0');
      expect(view(app)).toMatchObject({ menu: [], rows: [], message: null });
      tap(app, 'row:0');
      idle(facing === 'left' ? 8 : 10);
      expect(view(app).rows).toEqual([]);
      idle(1);
      expect(view(app)).toMatchObject({ mode: 'buy', quantity: null });
      expect(view(app).rows).toHaveLength(2);
      const out = xs.splice(0);
      press(app, 'b');
      expect(view(app).message).toBeNull();
      idle(20);
      expect(view(app)).toMatchObject({ mode: 'menu', message: { text: 'Anything else\nfor you today?' } });
      const back = xs.splice(0);
      // SELL is the bag: nothing moves.
      press(app, 'down', 'a', 'b');
      expect(xs).toEqual([]);
      return { out, back };
    };
    expect(camera('up')).toEqual({ out: [0, 8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 80], back: [72, 64, 56, 48, 40, 32, 24, 16, 8, 0, 0] });
    expect(camera('left').out.at(-1)).toBe(64);
  });

  it('shows the stock for the badge count when it opens', () => {
    const s = fresh();
    // A badge of the mart's game (contracts badgeCount): the fixture plays on Platinum's eight.
    s.badges.push('platinum:BADGE_ID_COAL' as Id);
    const app = open(s);
    tap(app, 'menu:0');
    expect(view(app).rows.map((r) => r.item)).toEqual([id('ITEM_CAPTURE_ORB'), id('ITEM_TONIC'), id('ITEM_LAMP_OIL')]);
  });
});

describe('start menu app', () => {
  it('lists the DS entries by state, remembers the cursor, opens the bag and closes on B/X', () => {
    const s = fresh();
    const deps = { registries, state: s, log: { stub: () => {} }, host: host() };
    let app = createApp({ app: 'start-menu' }, deps);
    const entries = () => (app.view() as StartMenuView).entries.map((e) => e.id);
    expect(entries()).toEqual(['bag', 'trainer', 'save', 'options', 'exit']);
    expect((app.view() as StartMenuView).cursor).toBe(0);
    press(app, 'down');
    expect(press(app, 'x')).toEqual({ app: 'start-menu' });
    s.party.push(setupPokemon(s, registries, 0, id('SPECIES_EMBERKIT'), 5));
    s.pokedex.obtained = true;
    app = createApp({ app: 'start-menu' }, deps);
    expect(entries()).toEqual(['pokedex', 'pokemon', 'bag', 'trainer', 'save', 'options', 'exit']);
    expect((app.view() as StartMenuView).cursor).toBe(3);
    s.bag.medicine = [{ item: id('ITEM_TONIC'), count: 2 }];
    tap(app, 'entry:2');
    expect(app.view().app).toBe('bag');
    press(app, 'right');
    expect((app.view() as BagView).rows).toEqual([{ item: id('ITEM_TONIC'), label: 'Tonic', count: 'x2', registered: false }]);
    expect((app.view() as BagView).description).toBe('A bitter tonic that restores\n20 HP of one companion.');
    press(app, 'b');
    expect(app.view().app).toBe('start-menu');
    expect(press(app, 'b')).toEqual({ app: 'start-menu' });
  });

  it('SAVE asks, saves through the host and closes the menu', () => {
    const s = fresh();
    const saves: GameState[] = [];
    const pose: boolean[] = [];
    const app = createApp({ app: 'start-menu' }, { registries, state: s, log: { stub: () => {} }, host: { ...host(saves, s), savePose: (on) => void pose.push(on) } });
    tap(app, 'entry:2');
    expect(app.view()).toMatchObject({ app: 'save', phase: 'ask' });
    expect(pose).toEqual([]);
    press(app, 'a');
    // Written at once; the notebook and the dial while "saving" shows, which no press cuts short.
    expect(app.view()).toMatchObject({ app: 'save', phase: 'saving', message: { dial: true } });
    expect(saves).toHaveLength(1);
    expect(pose).toEqual([true]);
    expect(press(app, 'a')).toBeNull();
    expect(app.view()).toMatchObject({ phase: 'saving' });
    saved(app);
    expect(app.view()).toMatchObject({ app: 'save', phase: 'done', message: { text: 'Ari wrote the record.', waiting: false } });
    expect((app.view() as SaveView).message.dial).toBeUndefined();
    expect(pose).toEqual([true, false]);
    expect(press(app, 'a')).toEqual({ app: 'start-menu' });
  });

  it('SAVE says "saved" only once the save is written, however long that takes', () => {
    const s = fresh();
    const write: SaveWrite = { state: 'writing' };
    const pose: boolean[] = [];
    const app = createApp({ app: 'start-menu' }, { registries, state: s, log: { stub: () => {} }, host: { ...host(), save: () => write, savePose: (on) => void pose.push(on) } });
    tap(app, 'entry:2');
    press(app, 'a');
    for (let i = 0; i < 10; i++) saved(app);
    expect(press(app, 'a')).toBeNull();
    expect(app.view()).toMatchObject({ phase: 'saving', message: { dial: true } });
    expect(pose).toEqual([true]);
    write.state = 'written';
    app.step({ held: [], pressed: [], touch: null });
    expect(app.view()).toMatchObject({ phase: 'done' });
    expect(pose).toEqual([true, false]);
  });

  it('EXIT with a save that is not written says why there, and tries again or goes back to the game: it never quits', () => {
    const s = fresh();
    const writes: SaveWrite[] = [];
    const pose: boolean[] = [];
    const save = () => (writes.push({ state: 'writing' }), writes.at(-1)!);
    const app = createApp({ app: 'start-menu' }, { registries, state: s, log: { stub: () => {} }, host: { ...host(), save, savePose: (on) => void pose.push(on) } });
    const fail = () => {
      Object.assign(writes.at(-1)!, { state: 'failed', failure: { error: 'The device is full.', again: 'Try again', back: 'Back to the game' } });
      saved(app);
    };
    const exit = () => {
      tap(app, 'entry:4');
      press(app, 'a');
      press(app, 'a');
    };
    exit();
    fail();
    expect(app.view()).toMatchObject({ app: 'save', phase: 'error', retry: true, message: { text: 'The device is full.' }, yes: 'Try again', no: 'Back to the game', cursor: 0 });
    expect(pose).toEqual([true, false]);
    // Try again: a new write. Written, "saved" shows, and A quits.
    press(app, 'a');
    expect(app.view()).toMatchObject({ phase: 'saving' });
    expect((app.view() as SaveView).retry).toBeUndefined();
    expect(writes).toHaveLength(2);
    writes[1]!.state = 'written';
    saved(app);
    expect(press(app, 'a')).toEqual({ app: 'start-menu', quit: true });
  });

  it('a save that was not written: B, the second answer and its tap go back to the game', () => {
    for (const back of [(app: AppModel) => press(app, 'b'), (app: AppModel) => press(app, 'down', 'a'), (app: AppModel) => tap(app, 'no')]) {
      const failure = { error: 'The device is full.', again: 'Try again', back: 'Back to the game' };
      const app = createApp({ app: 'start-menu' }, { registries, state: fresh(), log: { stub: () => {} }, host: { ...host(), save: () => ({ state: 'failed', failure }) } });
      tap(app, 'entry:4');
      press(app, 'a', 'a');
      saved(app);
      expect(app.view()).toMatchObject({ phase: 'error', cursor: 0 });
      expect(back(app)).toEqual({ app: 'start-menu' });
    }
  });

  it('EXIT in a Safari Game goes to the title with no save question: SAVE is hidden there', () => {
    const s = fresh();
    const flag = id('FLAG_SAFARI');
    s.flags[flag] = true;
    const safari = { ...registries, newGame: new Map([[record.id, { ...record, greatMarsh: { ...record.greatMarsh, flag } }]]) } as typeof registries;
    const saves: GameState[] = [];
    const app = createApp({ app: 'start-menu' }, { registries: safari, state: s, log: { stub: () => {} }, host: host(saves, s) });
    expect((app.view() as StartMenuView).entries.map((e) => e.id)).not.toContain('save');
    tap(app, `entry:${(app.view() as StartMenuView).entries.findIndex((e) => e.id === 'exit')}`);
    expect(press(app, 'a')).toEqual({ app: 'start-menu', quit: true });
    expect(saves).toHaveLength(0);
  });

  it('EXIT asks to go back to the title, then the save question: either answer quits, NO first stays', () => {
    const s = fresh();
    const saves: GameState[] = [];
    const app = createApp({ app: 'start-menu' }, { registries, state: s, log: { stub: () => {} }, host: host(saves, s) });
    const exit = () => tap(app, 'entry:4');
    exit();
    expect(app.view()).toMatchObject({ app: 'save', phase: 'ask', message: { text: 'Head back to the title?' }, cursor: 0 });
    press(app, 'b');
    expect(app.view().app).toBe('start-menu');
    // YES, then YES to saving: saved, and A on "saved" quits.
    exit();
    press(app, 'a');
    expect(app.view()).toMatchObject({ app: 'save', phase: 'ask', message: { text: 'Write your journey into the record?' } });
    press(app, 'a');
    expect(saves).toHaveLength(1);
    saved(app);
    expect(press(app, 'a')).toEqual({ app: 'start-menu', quit: true });
    // YES, then NO to saving: quits without a save.
    const again = createApp({ app: 'start-menu' }, { registries, state: s, log: { stub: () => {} }, host: host(saves, s) });
    tap(again, 'entry:4');
    press(again, 'a');
    expect(press(again, 'b')).toEqual({ app: 'start-menu', quit: true });
    expect(saves).toHaveLength(1);
  });

  it('auto-repeats a held d-pad (8 ticks, then every 4)', () => {
    const s = fresh();
    const app = createApp({ app: 'start-menu' }, { registries, state: s, log: { stub: () => {} }, host: host() });
    app.step({ held: ['down'], pressed: ['down'], touch: null });
    for (let i = 0; i < REPEAT_DELAY; i++) app.step({ held: ['down'], pressed: [], touch: null });
    expect((app.view() as StartMenuView).cursor).toBe(2);
  });

  it("repeats every 3 ticks in the bag (main.c's SetAutorepeat)", () => {
    const s = fresh();
    s.bag.items = Array.from({ length: 12 }, () => ({ item: id('ITEM_LAMP_OIL'), count: 1 }));
    const app = createApp({ app: 'bag-pick', pocket: 'items' }, { registries, state: s, log: { stub: () => {} }, host: host() });
    for (let t = 0; t <= 14; t++) app.step({ held: ['down'], pressed: t ? [] : ['down'], touch: null });
    expect((app.view() as BagView).cursor).toBe(4);
  });

  it('moves one stop for each quick press, let go and pressed again between two ticks', () => {
    const app = createApp({ app: 'start-menu' }, { registries, state: fresh(), log: { stub: () => {} }, host: host() });
    const stops: number[] = [];
    for (let i = 0; i <= REPEAT_DELAY; i++) {
      stops.push((app.view() as StartMenuView).cursor);
      app.step({ held: ['down'], pressed: ['down'], touch: null });
    }
    const count = new Set(stops).size;
    expect(stops).toEqual(stops.map((_, i) => i % count));
    expect((app.view() as StartMenuView).cursor).toBe((REPEAT_DELAY + 1) % count);
  });
});

describe('menu strings', () => {
  it('fail loudly when the pack lacks a label, and split pages on {clear}', () => {
    const partial = new Map([...registries.texts].filter(([k]) => k !== id('pl_msg_00000543_00015')));
    expect(() => new MenuText({ texts: partial, newGame: registries.newGame })).toThrow(/fixture:pl_msg_00000543_00015/);
    expect(plainPages('A{clear}B\n{var 0}', ['{x}'])).toEqual(['A', 'B\n{x}']);
    expect(moveCursor(6, 7, 2, 'up')).toBe(4);
  });
});

describe("the party's field moves of HMs nobody was taught (the fieldHms option)", () => {
  const more = loadGamePacks([pack]).registries;
  const moves = [['HM02', 'FLY', 'COBBLE'], ['HM03', 'SURF', 'FEN'], ['HM05', 'DEFOG', 'RELIC']].map(([hm, move, badge]) => ({ hm: id(`ITEM_${hm}`), move: id(`MOVE_${move}`), badge: id(`BADGE_ID_${badge}`) }));
  moves.forEach(({ hm, move }, i) => {
    (more.items as Map<Id, Item>).set(hm, { ...more.items.get(id('ITEM_LESSON_DIG'))!, id: hm, sourceIndex: 990 + i, tm: move });
    (more.moves as Map<Id, Move>).set(move, { ...more.moves.get(id('MOVE_SURF'))!, id: move, sourceIndex: 900 + i, name: move.replace('fixture:MOVE_', '') });
  });
  more.species.get(id('SPECIES_MOSSLET'))!.tms.push(...moves.map((m) => m.hm));

  /** What the menu of each Pokémon offers between SUMMARY and SWITCH. */
  function offers(fieldHms: number, { knows = [], refused = [] }: { knows?: string[]; refused?: string[] } = {}): string[][] {
    const s = fresh();
    s.party = [['SKYLET', []], ['MOSSLET', knows], ['MOSSLET', []]].map(([species, m], i) => setupPokemon(s, more, i, id(`SPECIES_${species as string}`), 9, [id('MOVE_BOP'), ...(m as string[]).map((n) => id(`MOVE_${n}`))]));
    s.bag.tmhms = moves.map((m) => ({ item: m.hm, count: 1 }));
    s.badges = moves.map((m) => m.badge);
    const h = host();
    h.setOption('fieldHms', fieldHms);
    const app = createApp({ app: 'start-menu' }, { registries: more, state: s, log: { stub: () => {} }, host: { ...h, fieldMoveCheck: (_, move) => (refused.some((n) => move === id(`MOVE_${n}`)) ? 'location' : null) } });
    tap(app, 'entry:0');
    return s.party.map((_, i) => {
      tap(app, `slot:${i}`);
      const labels = (app.view() as PartyView).menu!.entries.map((e) => e.label.replace(/[^A-Z]/g, ''));
      press(app, 'b');
      return labels.slice(1, labels.indexOf('SWAP'));
    });
  }
  it('only Fly and Defog, where they work, on those that could learn them', () => {
    expect(offers(0)).toEqual([[], ['FLY', 'DEFOG'], ['FLY', 'DEFOG']]);
    expect(offers(0, { refused: ['FLY'] })).toEqual([[], ['DEFOG'], ['DEFOG']]);
  });
  it('not while a Pokémon knows the move; off, only what each knows', () => {
    expect(offers(0, { knows: ['FLY'] })).toEqual([[], ['FLY', 'DEFOG'], ['DEFOG']]);
    expect(offers(1, { knows: ['FLY'] })).toEqual([[], ['FLY'], []]);
  });
});
