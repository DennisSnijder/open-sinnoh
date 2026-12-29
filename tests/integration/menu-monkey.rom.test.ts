/**
 * Random presses in the menus on the real game (OPENSINNOH_NDS_ROM): whatever a player presses, no menu throws and each can draw what it shows.
 * The move relearner's CANCEL once ended the game, and no test had pressed it.
 */
import { describe, it } from 'vitest';
import { createUnderground, DEFAULT_CLOCK, Prng, type Button, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, giveItem, setupPokemon, type AppHost, type AppRequest, type GameState, type Registries } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { reminderMoves } from '@opensinnoh/services';
import { romSlice } from '../rom.ts';
import { SEEDS } from '../soak.ts';

const P = (s: string) => `platinum:${s}` as Id;
const BUTTONS: Button[] = ['a', 'a', 'a', 'b', 'up', 'down', 'left', 'right', 'x', 'y', 'l', 'r', 'start', 'select'];
const TAPS = ['back', 'cancel', 'yes', 'no', 'up', 'down', 'close', ...[0, 1, 2, 3, 5].flatMap((n) => ['row', 'slot', 'entry', 'menu', 'pocket', 'tab', 'move', 'page'].map((k) => `${k}:${n}`))];
const PRESSES = 1500;

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('random presses in the menus (OPENSINNOH_NDS_ROM)', () => {
  let registries: Registries;
  const start = (seed: number): GameState => {
    const all = loadGamePacks([romSlice().pack]);
    registries = all.registries;
    const s = newGameState([...registries.newGame.values()][0]!, registries, all.loaded.order, seed);
    ['PIPLUP', 'STARLY', 'BIDOOF', 'EEVEE', 'GEODUDE', 'BUDEW'].forEach((x, i) => s.party.push(setupPokemon(s, registries, i, P(`SPECIES_${x}`), 20 + i)));
    s.party[1]!.moves.length = s.party[1]!.pp.length = s.party[1]!.ppUps.length = 2;
    s.party[2]!.hp = 0;
    for (const id of registries.items.keys()) giveItem(s, registries, id, 3);
    s.money = 500_000;
    s.registeredWheel = [P('ITEM_BICYCLE'), P('ITEM_OLD_ROD')];
    // The scripts that open the decoration shop and the Underground make it.
    createUnderground(s, seed);
    Object.assign(s.pokedex, { obtained: true, national: true, seen: [...registries.species.keys()], caught: s.party.map((m) => m.species) });
    return s;
  };
  const APPS: Record<string, (s: GameState) => AppRequest> = {
    'start menu': () => ({ app: 'start-menu' }),
    'move relearner': (s) => ({ app: 'move-reminder', slot: 0, moves: reminderMoves(registries, s.party[0]!), tutor: false }),
    'move relearner, room for a move': (s) => ({ app: 'move-reminder', slot: 1, moves: reminderMoves(registries, s.party[1]!), tutor: false }),
    'move tutor': () => ({ app: 'move-reminder', slot: 3, moves: [P('MOVE_SWIFT')], tutor: true }),
    'summary, a move to forget': () => ({ app: 'summary-teach', slot: 0, move: P('MOVE_SWIFT') }),
    'party, pick one': () => ({ app: 'party', mode: 'select' }),
    'party, for a trade': () => ({ app: 'party', mode: 'trade' }),
    'party, Day Care': () => ({ app: 'daycare-select' }),
    'bag, pick an item': () => ({ app: 'bag-pick', pocket: 'berries' }),
    'boxes, deposit': () => ({ app: 'storage', mode: 'deposit' }),
    'boxes, withdraw': () => ({ app: 'storage', mode: 'withdraw' }),
    'boxes, move': () => ({ app: 'storage', mode: 'move' }),
    'Easy Chat': () => ({ app: 'easy-chat', words: 2 }),
    'Poffin Case': () => ({ app: 'poffin-case' }),
    'Poffin cooking': () => ({ app: 'poffin-cooking' }),
    'Mystery Gift': () => ({ app: 'mystery-gift' }),
    'Town Map': () => ({ app: 'town-map' }),
    'boxes, items': () => ({ app: 'storage', mode: 'items' }),
    'boxes, compare': () => ({ app: 'storage', mode: 'compare' }),
    'party, an order': () => ({ app: 'party-order', count: 3 }),
    'party, a contest': () => ({ app: 'contest-select', rank: 0, type: 0 }),
    'Poké Mart': () => ({ app: 'mart', mart: [...registries.marts.keys()][0]!, countVar: null, greeting: null }),
    'Poké Mart, selling': () => ({ app: 'mart', mart: [...registries.marts.keys()][0]!, countVar: null, greeting: null, start: 'sell' }),
    'seal shop': () => ({ app: 'mart', seals: 0, greeting: null }),
    'decoration shop': () => ({ app: 'mart', goods: 0, countVar: null, greeting: null }),
    'naming a Pokémon': (s) => ({ app: 'naming', kind: 'pokemon', initial: '', maxLength: 10, gender: 'male', pokemon: { species: s.party[0]!.species, form: 0, gender: 'male' } }),
    'item wheel': () => ({ app: 'item-wheel' }),
    'Underground menu': () => ({ app: 'ug-menu' }),
    'Underground PC': () => ({ app: 'ug-pc' }),
    signature: () => ({ app: 'signature' }),
  };

  it.each(Object.keys(APPS))('%s', (name) => {
    for (const seed of SEEDS) {
      const rng = new Prng(seed);
      const pick = <T,>(of: readonly T[]): T => of[rng.below(of.length)]!;
      let state = start(seed);
      const host: AppHost = { options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => 'location', useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
      const open = () => createApp(APPS[name]!(state), { registries, state, log: { stub: () => {} }, host });
      let app = open();
      const last: string[] = [];
      for (let n = 0; n < PRESSES; n++) {
        const tap = rng.below(4) === 0 ? pick(TAPS) : undefined;
        const b = pick(BUTTONS);
        last.push(tap ?? b);
        try {
          let result = app.step(tap !== undefined ? { held: [], pressed: [], touch: null, tap } : { held: [b], pressed: [b], touch: null });
          if (!result) app.view();
          for (let i = rng.below(20); i > 0 && !result; i--) {
            result = app.step({ held: [], pressed: [], touch: null });
            if (!result) app.view();
          }
          if (result) {
            // What it changed may leave nothing to open it for: each time a new game.
            state = start(seed + n);
            app = open();
            last.length = 0;
          }
        } catch (e) {
          throw new Error(`${name}, seed ${seed}, after ${last.slice(-25).join(' ')}: ${(e as Error).message}`, { cause: e });
        }
      }
    }
  });
});
