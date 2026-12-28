/**
 * The five walks with a partner (Cheryl, Mira, Riley, Marley, Buck) by their maps' own scripts, for the tests of a battle lost
 * on the way. It runs in this version and, as text, in an older one's tree (tests/old-tree.ts): packages only, no vitest.
 */
import { setupPokemon, type CreateBattle, type GameState, type SaveEnvelope } from '@opensinnoh/contracts';
import type { Button, Id, PackData } from '@opensinnoh/core';
import { createGame, CountingStubLog, type Game } from '@opensinnoh/game';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld, MOVEMENT_TYPE_FOLLOW_PLAYER } from '@opensinnoh/world';

export const p = (id: string) => `platinum:${id}` as Id;
export type Tile = [x: number, z: number];

/**
 * `met`: where the player stands to meet the partner, and the button that starts it; `waits`: the partner's own tile;
 * `state`: the walk's var (2: done); `wild`: a tile of the map's encounters. `pair`: the step between two trainers who see
 * the player together, and `end`: the step that ends the walk, each from a tile with a button.
 */
export interface Walk { name: string; zone: string; trainer: string; met: Step; waits: Tile; state: string; wild: Tile; pair: Step; end: Step }
export type Step = [x: number, z: number, button: Button];
export const WALKS: Walk[] = [
  { name: 'CHERYL', zone: 'ETERNA_FOREST', trainer: 'CHERYL_ETERNA_FOREST', met: [28, 86, 'up'], waits: [28, 83], state: 'ETERNA_FOREST_FOLLOWER_CHERYL_STATE', wild: [14, 65], pair: [38, 66, 'down'], end: [81, 36, 'right'] },
  { name: 'MIRA', zone: 'WAYWARD_CAVE_1F', trainer: 'MIRA_WAYWARD_CAVE', met: [72, 14, 'a'], waits: [72, 13], state: 'WAYWARD_CAVE_1F_FOLLOWER_MIRA_STATE', wild: [72, 14], pair: [75, 31, 'up'], end: [41, 52, 'down'] },
  { name: 'RILEY', zone: 'IRON_ISLAND_B2F_LEFT_ROOM', trainer: 'RILEY_IRON_ISLAND', met: [36, 3, 'left'], waits: [34, 3], state: 'IRON_ISLAND_B2F_LEFT_ROOM_FOLLOWER_RILEY_STATE', wild: [34, 4], pair: [25, 30, 'down'], end: [22, 40, 'left'] },
  { name: 'MARLEY', zone: 'VICTORY_ROAD_1F_ROOM_2', trainer: 'MARLEY_VICTORY_ROAD', met: [4, 58, 'right'], waits: [7, 58], state: 'VICTORY_ROAD_1F_ROOM_2_FOLLOWER_MARLEY_STATE', wild: [3, 57], pair: [8, 48, 'up'], end: [52, 20, 'up'] },
  { name: 'BUCK', zone: 'STARK_MOUNTAIN_ROOM_2', trainer: 'BUCK_STARK_MOUNTAIN', met: [42, 70, 'up'], waits: [42, 68], state: 'STARK_MOUNTAIN_ROOM_2_FOLLOWER_BUCK_STATE', wild: [42, 66], pair: [53, 12, 'up'], end: [47, 4, 'up'] },
];

/** What the next battle comes to, and the last one's trainers and partner. */
export const battle = { outcome: 'won' as 'won' | 'lost', trainers: [] as Id[], partner: undefined as Id | undefined, kind: '' };
const standIn: CreateBattle = (setup, deps) => {
  Object.assign(battle, { trainers: setup.trainers, partner: setup.partner, kind: setup.kind });
  const party = structuredClone(deps.party);
  if (battle.outcome === 'lost') for (const mon of party) mon.hp = 0;
  const result = { outcome: battle.outcome, turns: 1, ballsThrown: 0, defeated: 1, party, money: deps.money, bag: deps.bag, caught: null, seen: [], levelled: [] };
  let ticks = 0;
  return {
    step: () => void ticks++, choose: () => {}, view: () => ({ battlers: [] }) as never, prompting: () => false, waitsForButton: () => false, onScreen: () => [],
    done: () => (ticks > 2 ? result : null), ending: () => null, app: () => null, appDone: () => {},
  };
};

function tap(game: Game, button: Button): void {
  game.press(button);
  game.tick();
  game.release(button);
  for (let i = 0; i < 4; i++) game.tick();
}
/** A through all that is said, until the player can walk (and save) again. */
export function settle(game: Game): void {
  for (let i = 0; i < 4; i++) game.tick();
  for (let i = 0; i < 4000 && !game.canSave(); i++) tap(game, game.scripts.running() || game.blackOutScreen() ? 'a' : 'b');
  if (!game.canSave()) throw new Error(`never idle at ${JSON.stringify(game.state.player)}: ${JSON.stringify(game.scripts.view().message)}`);
}
/** Holds a direction (or A) until a script starts. */
export function startsScript(game: Game, button: Button): void {
  for (let i = 0; i < 200 && !game.scripts.running(); i++) {
    if (button === 'a') tap(game, 'a');
    else {
      game.press(button);
      game.tick();
    }
  }
  game.release(button);
  if (!game.scripts.running()) throw new Error(`no script starts at ${JSON.stringify(game.state.player)}`);
}

/** The game with a party, on a map loaded afresh (its transition script runs). */
function arrive(game: Game, zone: string, [x, z]: Tile, facing: GameState['player']['facing'], edit: (s: GameState) => void = () => {}): void {
  const save = JSON.parse(JSON.stringify(game.save())) as SaveEnvelope;
  Object.assign(save.state, { player: { zone: p(`MAP_HEADER_${zone}`), x, z, y: 0, facing }, objects: [], follower: null, partyFollower: null });
  edit(save.state);
  game.load(save, 'arrival');
  settle(game);
}

const facingOf = (b: Button) => (b === 'a' ? 'up' : b) as GameState['player']['facing'];
/** Goes to where the partner waits and starts the walk by the map's own event. */
export function meet(game: Game, walk: Walk): void {
  const [x, z, button] = walk.met;
  // No wild Pokémon on the way.
  arrive(game, walk.zone, [x, z], facingOf(button), (s) => (s.repel = 100));
  startsScript(game, button);
  settle(game);
  if (!game.state.hasPartner || !game.state.follower) throw new Error(`${walk.name} does not walk along`);
}
/** The walk under way from another tile: the save edited, the partner a step behind. */
export function walkOn(game: Game, [x, z]: Tile, button: Button = 'up'): void {
  const [dx, dz] = ({ up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] } as Record<string, Tile>)[button]!;
  const save = JSON.parse(JSON.stringify(game.save())) as SaveEnvelope;
  Object.assign(save.state.player, { x, z, facing: facingOf(button) });
  for (const o of [save.state.follower!, save.state.objects.find((o) => o.movementType === MOVEMENT_TYPE_FOLLOW_PLAYER)!]) Object.assign(o, { x: x + dx, z: z + dz, facing: facingOf(button) });
  game.load(save);
  settle(game);
}

/** A battle beside the partner that is lost: a wild one of the map's, or against two of its trainers. */
export function loseBattle(game: Game, walk: Walk, kind: 'wild' | 'trainer'): void {
  Object.assign(battle, { outcome: 'lost', kind: '' });
  if (kind === 'wild') {
    walkOn(game, walk.wild);
    game.state.repel = 0;
    // Flash or Defog used: Sweet Scent brings nothing in the dark or in fog.
    game.state.weather = p('OVERWORLD_WEATHER_CLEAR');
    game.world.sweetScent(0);
  } else {
    const [x, z, button] = walk.pair;
    walkOn(game, [x, z], button);
    startsScript(game, button);
  }
  for (let i = 0; i < 4000 && !battle.kind; i++) {
    if (kind === 'wild') game.tick();
    else tap(game, 'a');
  }
  if (battle.kind !== kind || battle.partner !== p(`TRAINER_${walk.trainer}`) || battle.trainers.length !== (kind === 'wild' ? 0 : 2)) throw new Error(`not the battle meant: ${JSON.stringify(battle)}`);
}

/** A new game with a party, whose last Pokémon Center is Jubilife's. */
export function walkGame(packs: PackData[]): Game {
  const game = createGame({ packs, createWorld, createScriptRunner, createApp, createBattle: standIn, createPoketch, seed: 1, log: new CountingStubLog(() => {}), now: () => '1970-01-01T00:00:00.000Z' });
  settle(game);
  game.state.party = [0, 1].map((slot) => setupPokemon(game.state, game.registries, slot, p('SPECIES_BIDOOF'), 60));
  game.state.blackOut = p('MAP_HEADER_JUBILIFE_CITY_POKECENTER_1F');
  return game;
}
