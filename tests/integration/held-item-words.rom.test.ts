/**
 * What the party and the Battle Castle say of a held item, with its article ("an Oran Berry", the ROM's own bank: decomp
 * StringTemplate_SetItemNameWithArticle), and that only Giratina holds the Griseous Orb (OPENSINNOH_NDS_ROM).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, ENGLISH, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, dexOf, giveItem, itemCount, setupPokemon, type AppHost, type AppModel, type AppRequest, type BagView, type CastleView, type GameState, type PartyView, type Registries } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { plainText } from '@opensinnoh/menus';
import { castleState, noUnlocks, receiveCastlePoints } from '@opensinnoh/services';
import { createApp } from '../fixtures/settled.ts';
import { romSlice } from '../rom.ts';

const P = (s: string) => `platinum:${s}` as Id;
const BERRY = P('ITEM_ORAN_BERRY');
const ORB = P('ITEM_GRISEOUS_ORB');
const idle = { held: [] as Button[], pressed: [] as Button[], touch: null };
/** Color marks out, line breaks as spaces. */
const words = (s: string) => s.replace(/\{color \d+\}/g, '').replace(/\s+/g, ' ');

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('the words for a held item (OPENSINNOH_NDS_ROM)', () => {
  let registries: Registries;
  const start = (species: string[]): GameState => {
    const all = loadGamePacks([romSlice().pack]);
    registries = all.registries;
    const s = newGameState([...registries.newGame.values()][0]!, registries, all.loaded.order, 1);
    species.forEach((x, i) => s.party.push(setupPokemon(s, registries, i, P(`SPECIES_${x}`), 20)));
    return s;
  };
  const open = (state: GameState, request: AppRequest): AppModel => {
    const host: AppHost = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => 'location', useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
    return createApp(request, { registries, state, log: { stub: () => {} }, host });
  };
  const tap = (app: AppModel, ...taps: string[]) => taps.forEach((t) => app.step({ ...idle, tap: t }));
  const press = (app: AppModel, ...buttons: Button[]) => buttons.forEach((b) => (app.step({ held: [b], pressed: [b], touch: null }), app.step(idle)));
  const text = (id: string) => words(registries.texts.get(P(id))!.text);
  /** The first page of a message, filled in (Korean puts particles behind the names). */
  const filled = (id: string, ...slots: string[]) => words(plainText(registries.texts.get(P(id))!.text.split('{clear}')[0]!, slots));
  const withArticle = (item: Id) => text(`text/393/${registries.items.get(item)!.sourceIndex}`);
  const name = (s: GameState, i: number) => registries.species.get(s.party[i]!.species)!.name;

  /** The party's ITEM → GIVE for `slot`, then `item` in the bag. */
  const give = (s: GameState, slot: number, item: Id): AppModel => {
    const app = open(s, { app: 'start-menu' });
    tap(app, 'entry:0', `slot:${slot}`);
    const label = registries.texts.get(P('PartyMenu_Text_Item'))!.text;
    tap(app, `menu:${(app.view() as PartyView).menu!.entries.findIndex((e) => e.label === label)}`, 'menu:0');
    const pockets = Object.keys(s.bag);
    tap(app, `pocket:${pockets.indexOf(registries.items.get(item)!.pocket)}`);
    tap(app, `row:${(app.view() as BagView).rows.findIndex((r) => r.item === item)}`);
    return app;
  };

  it('the party names what a Pokémon already holds with its article', () => {
    const s = start(['PIPLUP', 'STARLY']);
    s.party[0]!.heldItem = BERRY;
    giveItem(s, registries, P('ITEM_POTION'), 1);
    const v = give(s, 0, P('ITEM_POTION')).view() as PartyView;
    const said = filled('PartyMenu_Text_MonAlreadyHoldingItemsSwitchItems', name(s, 0), withArticle(BERRY));
    // French and Spanish have the bare name there.
    if (dexOf(registries).language === ENGLISH) expect(withArticle(BERRY)).not.toBe(registries.items.get(BERRY)!.name);
    expect(words(v.message!.text)).toBe(said);
  });

  it('only Giratina can hold the Griseous Orb', () => {
    const s = start(['PIPLUP', 'GIRATINA']);
    giveItem(s, registries, ORB, 1);
    const app = give(s, 0, ORB);
    expect(words((app.view() as PartyView).message!.text)).toBe(filled('PartyMenu_Text_MonCannotHoldItem', name(s, 0), withArticle(ORB)));
    expect(s.party[0]!.heldItem).toBeNull();
    expect(itemCount(s, ORB)).toBe(1);
    give(s, 1, ORB);
    expect(s.party[1]!.heldItem).toBe(ORB);
  });

  it('the Battle Castle too', () => {
    const s = start(['PIPLUP', 'STARLY', 'SHINX']);
    castleState(s);
    receiveCastlePoints(s, registries, 0, 500);
    const party = s.party.map((m) => structuredClone(m));
    party[0]!.heldItem = BERRY;
    const app = open(s, { app: 'castle', mode: 'self', challengeType: 0, party, opponents: party, unlocked: noUnlocks() });
    // RENTAL, BERRIES or ITEMS, the first one, YES.
    press(app, 'a', 'down', 'a', 'a', 'a', 'a');
    const v = app.view() as CastleView;
    expect(words(v.message ?? '')).toBe(filled('BattleCastleSelfApp_Text_AlreadyHoldingItem', name(s, 0), withArticle(BERRY)));
  });
});
