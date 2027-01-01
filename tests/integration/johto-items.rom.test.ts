/**
 * What the player carries, in Johto (both ROMs): HeartGold's Apricorn Box shows the Apricorns in it, and Sinnoh's Town Map does
 * not pretend to show Johto, from the bag, on Y, on the walls or for Fly.
 */
import { fillVars, parseTextMarkup, printTextMarkup, type BagView, type StartMenuView, type TownMapView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import type { Game } from '@opensinnoh/game';
import { beforeAll, describe, expect, it } from 'vitest';
import { at, johtoGame, playedEnd, savedGame } from '../johto-game.ts';
import { JOHTO_ROMS, johtoSlice } from '../johto-rom.ts';

const BOX = 'hgss:ITEM_APRICORN_BOX' as Id;
const TOWN_MAP = 'platinum:ITEM_TOWN_MAP' as Id;
const KEY_ITEMS = 7;
const CENTER = 'OLIVINE_POKECENTER_1F';
type Save = ReturnType<typeof savedGame>;

function press(game: Game, button: Parameters<Game['press']>[0]) {
  game.press(button);
  game.tick();
  game.release(button);
  for (let i = 0; i < 30; i++) game.tick();
}
function arrive(save: Save, zone: string, x: number, z: number, change: (state: Save['state']) => void = () => {}): Game {
  const game = johtoGame(1);
  const there = at(save, zone, x, z, 'up');
  change(there.state);
  game.load(there, 'arrival');
  for (let i = 0; i < 300 && !game.canSave(); i++) game.tick();
  return game;
}
/** The message on screen, whole, read to its end. */
function read(game: Game): string {
  const pages: string[] = [];
  for (let i = 0; i < 20 && game.scripts.running(); i++) {
    for (let t = 0; t < 120; t++) game.tick();
    const text = game.scripts.view().message?.text;
    if (text && text !== pages.at(-1)) pages.push(text);
    press(game, 'a');
  }
  return pages.join('\n');
}
/** USE on `item` in the bag. */
function use(game: Game, item: Id): BagView {
  press(game, 'x');
  game.tap(`entry:${(game.app() as StartMenuView).entries.findIndex((e) => e.id === 'bag')}`);
  for (let i = 0; i < 90; i++) game.tick();
  const view = () => game.app() as BagView;
  for (let i = 0; i < 8 && view().pocketTypes[view().pocket] !== KEY_ITEMS; i++) press(game, 'right');
  const row = view().rows.findIndex((r) => r.item === item);
  expect(row, `${item} in the bag`).toBeGreaterThanOrEqual(0);
  game.tap(`row:${row}`);
  for (let i = 0; i < 30; i++) game.tick();
  const { menu } = view();
  expect(menu?.entries[0]?.label).toBe(game.registries.texts.get('platinum:Bag_Text_Use' as Id)!.text);
  game.tap('menu:0');
  for (let i = 0; i < 90; i++) game.tick();
  return view();
}

describe.skipIf(!JOHTO_ROMS)('Johto: the Apricorn Box and the Town Map (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  let save: Save;
  beforeAll(async () => {
    save = savedGame(await playedEnd('j11-home.replay'));
  }, 300_000);
  /** Olivine City, in the language of the add-on's ROM. */
  const olivine = () => johtoGame(1).registries.zones.get('hgss:MAP_OLIVINE' as Id)!.name!;
  const carry = (state: Save['state']) => {
    const key = (state.bag.key_items ??= []);
    for (const item of [BOX, TOWN_MAP]) if (!key.some((s) => s.item === item)) key.push({ item, count: 1 });
    state.apricorns!.box = [3, 0, 12, 0, 0, 0, 99];
  };

  it('the Apricorn Box opens on the kinds that are in it, with how many; CLOSE and B go back to the bag', () => {
    const game = arrive(save, CENTER, 6, 9, carry);
    const v = use(game, BOX);
    expect(v).toMatchObject({ mode: 'apricorns', pockets: [game.registries.items.get(BOX)!.name], message: null, cursor: 0 });
    expect(v.rows.map((r) => [r.item, r.count!.replace(/\D/g, '')])).toEqual([
      ['hgss:ITEM_RED_APRICORN', '3'],
      ['hgss:ITEM_BLU_APRICORN', '12'],
      ['hgss:ITEM_BLK_APRICORN', '99'],
    ]);
    press(game, 'down');
    expect((game.app() as BagView).description).toBe(game.registries.texts.get(game.registries.items.get('hgss:ITEM_BLU_APRICORN' as Id)!.description!)!.text);
    press(game, 'b');
    expect(game.app()).toMatchObject({ app: 'bag', mode: 'field' });
    expect(use(arrive(save, CENTER, 6, 9, (s) => (carry(s), (s.apricorns!.box = [0, 0, 0, 0, 0, 0, 0]))), BOX)).toMatchObject({ mode: 'apricorns', rows: [], cursor: 0 });
  }, 300_000);

  it('the Apricorn Box opens on Y, and closes to the field', () => {
    const game = arrive(save, CENTER, 6, 9, (s) => (carry(s), (s.registeredItem = BOX)));
    press(game, 'y');
    expect(game.app()).toMatchObject({ app: 'bag', mode: 'apricorns' });
    for (let i = 0; i < 3; i++) press(game, 'down');
    press(game, 'a');
    for (let i = 0; i < 60; i++) game.tick();
    expect(game.app()).toBeNull();
    expect(game.canSave()).toBe(true);
  }, 300_000);

  it('the Town Map says it is of Sinnoh in Johto, whichever door was last, and opens in Sinnoh', () => {
    const place = olivine();
    const { text } = johtoGame(1).registries.texts.get('platinum:OpenSinnoh_TownMap_Elsewhere' as Id)!;
    const elsewhere = printTextMarkup(fillVars(parseTextMarkup(text), () => [{ kind: 'chars', value: place }]));
    for (const change of [carry, (s: Save['state']) => (carry(s), (s.escapeLocation = { zone: 'platinum:MAP_HEADER_CANALAVE_CITY' as Id, x: 44, z: 751, facing: 'down' }))]) {
      const v = use(arrive(save, CENTER, 6, 9, change), TOWN_MAP);
      // The whole page, or a short one's text that is there by now.
      expect(v.message?.page ?? v.message?.text).toBe(elsewhere);
    }
    const game = arrive(save, CENTER, 6, 9, (s) => (carry(s), (s.registeredItem = TOWN_MAP)));
    press(game, 'y');
    expect(game.app()).toBeNull();
    expect(read(game)).toContain(place);
    const home = arrive(save, 'NEW_BARK', 699, 400, (s) => {
      carry(s);
      s.registeredItem = TOWN_MAP;
      Object.assign(s.player, { zone: 'platinum:MAP_HEADER_CANALAVE_CITY', x: 44, z: 751 });
    });
    press(home, 'y');
    for (let i = 0; i < 60; i++) home.tick();
    expect((home.app() as TownMapView).player).not.toBeNull();
  }, 300_000);

  it("the map on a Pokémon Center's wall is Johto's, and says where it hangs", () => {
    const game = arrive(save, CENTER, 4, 9);
    press(game, 'a');
    const words = read(game);
    expect(game.app()).toBeNull();
    expect(words).toContain('Johto');
    expect(words).toContain(olivine());
    expect(game.canSave()).toBe(true);
  }, 300_000);

  it("Cherrygrove's guide does not promise the Town Map on a Pokégear", () => {
    const { texts } = johtoGame(1).registries;
    const ids = ['10', '11', '12'].map((n) => `hgss:msg_0550_T21_000${n}`);
    const words = ids.map((id) => texts.get(id as Id)!.text).join('\n');
    // Ours in the add-on's language, none of them the ROM's.
    for (const t of johtoSlice().registries.texts!.filter((t) => ids.includes(t.id))) expect(words).not.toContain(t.text);
    expect(words).not.toMatch(/Town Map|Touch\sScreen/);
  });
});
