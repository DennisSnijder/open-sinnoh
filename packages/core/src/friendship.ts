/**
 * How a Pokémon's friendship changes (behavioral reference: pret/pokeplatinum src/pokemon.c Pokemon_UpdateFriendship,
 * Pokemon_DoPoisonDamage). Independent implementation. Items carry their own changes (services `useItem`).
 */
import { MAX_FRIENDSHIP, type Dex, type Pokemon } from './pokemon.ts';

/** Decomp sFriendshipChangeTable: the change below 100, below 200, and from 200. */
const CHANGES = {
  levelUp: [5, 3, 2],
  /** FRIENDSHIP_EVENT_BEAT_GYM_LEADER_E4_OR_CHAMPION. */
  beatLeader: [3, 2, 1],
  /** FRIENDSHIP_EVENT_LEARN_TMHM. */
  learnMachine: [1, 1, 0],
  /** FRIENDSHIP_EVENT_WALK_CYCLE: `walkFriendship` draws whether it happens. */
  walk: [1, 1, 1],
  faint: [-1, -1, -1],
  /** FRIENDSHIP_EVENT_BATTLE_FAINT_HIGH_LVL_DIFF. */
  faintFarBelow: [-5, -5, -10],
  /** FRIENDSHIP_EVENT_POISON_SURVIVE. */
  poisonFaint: [-5, -5, -10],
  contestWin: [3, 2, 1],
} as const;
export type FriendshipEvent = keyof typeof CHANGES;

/**
 * The friendship after an event. A gain is one more in a Luxury Ball, then half as much again with a Soothe Bell. The
 * DS's third bonus, on the map of the egg's location, never applies: Platinum's eggs come from the Day-Care couple and
 * from people, which are no maps.
 */
export function friendshipAfter(event: FriendshipEvent, friendship: number, luxuryBall: boolean, sootheBell: boolean): number {
  let change: number = CHANGES[event][friendship >= 200 ? 2 : friendship >= 100 ? 1 : 0];
  if (change > 0) {
    if (luxuryBall) change++;
    if (sootheBell) change = Math.floor((change * 150) / 100);
  }
  return Math.max(0, Math.min(MAX_FRIENDSHIP, friendship + change));
}

/** Applies an event to a Pokémon. An egg's friendship is its cycles: unchanged. */
export function updateFriendship(dex: Dex, mon: Pokemon, event: FriendshipEvent): void {
  if (mon.isEgg) return;
  mon.friendship = friendshipAfter(event, mon.friendship, mon.ball.endsWith(':ITEM_LUXURY_BALL'), dex.holdEffect(mon.heldItem).holdEffect === 'FRIENDSHIP_UP');
}

/** The steps between two `walkFriendship` (decomp Field_UpdateFriendship). */
export const FRIENDSHIP_STEPS = 128;

/** Decomp Field_CalculateFriendship: each party Pokémon likes the walk half of the time (an egg's draw is taken too). */
export function walkFriendship(dex: Dex, party: readonly Pokemon[], rand: () => number): void {
  for (const mon of party) if (!(rand() & 1)) updateFriendship(dex, mon, 'walk');
}

/** The steps between two `poisonDamage` (decomp Field_UpdatePoison). */
export const POISON_STEPS = 4;

/**
 * Decomp Pokemon_DoPoisonDamage: every poisoned party Pokémon loses 1 HP, but never its last one. One left with 1 HP
 * counts as fainted: it likes its trainer less, and the field's script then cures it (Pokemon_TrySurvivePoison).
 */
export function poisonDamage(dex: Dex, party: readonly Pokemon[]): 'none' | 'poisoned' | 'fainted' {
  let result: 'none' | 'poisoned' | 'fainted' = 'none';
  for (const mon of party) {
    if (mon.isEgg || mon.hp === 0 || (mon.status !== 'poison' && mon.status !== 'toxic')) continue;
    if (mon.hp > 1) mon.hp--;
    if (mon.hp === 1) {
      result = 'fainted';
      updateFriendship(dex, mon, 'poisonFaint');
    } else if (result === 'none') result = 'poisoned';
  }
  return result;
}
