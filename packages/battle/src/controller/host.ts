/**
 * What the battle controller shares with its parts (protocol.ts, catching.ts). A part reads and
 * writes the battle through a host interface that lists all it needs; the controller itself is the host.
 */
import type { Battle as SimBattle } from '@pkmn/sim';
import type { BattleDeps, BattleOutcome, BattlerView } from '@opensinnoh/contracts';
import type { Id, Pokemon, StatusCondition } from '@opensinnoh/core';
import type { BattleText } from '../messages.ts';

/** The sim's Pokémon, with the fields we write (level, move slots) writable. */
export type SimMon = { -readonly [K in keyof SimBattle['p1']['pokemon'][number]]: SimBattle['p1']['pokemon'][number][K] };
export type Tick = Generator<void, void, void>;

/** A battler: the DS id (0–3), the Pokémon out and what the scene shows of it. */
export interface Side {
  id: number;
  mon: Pokemon;
  view: BattlerView;
  hpTemp: number;
  expTemp: number;
  /** It has a substitute (decomp VOLATILE_CONDITION_SUBSTITUTE), whether or not the doll stands in its place now (`view.substitute`). */
  substitute?: boolean;
}

/**
 * One battler's party in the battle: the Pokémon, their sim twins (null for eggs), the one out. In a double where
 * one owner has two out (the player in 3 and 19, the trainer in 3) its two battlers' teams share `party` and `sims`
 * and differ in `active`.
 */
export interface Team {
  party: Pokemon[];
  sims: (SimMon | null)[];
  /** The party slot out; -1 while the battler stands empty, its fainted Pokémon revived (`emptySlot`). */
  active: number;
  empty?: SimMon;
}

/** The host's members all the parts use. */
export interface BattleHost {
  readonly deps: BattleDeps;
  readonly text: BattleText;
  /** Every battler's team by DS id. */
  readonly teams: readonly Team[];
  /** Set when the battle is over. */
  outcome: BattleOutcome | null;
  activeSim(team: Team): SimMon;
  /** Prints the message and holds it, `frames` ticks if not the usual ones. */
  say(message: string, frames?: number): Tick;
  /** Prints the message; the next thing follows it at once. */
  print(message: string): Tick;
  /** The wait after a message, or another the scripts let a button end. */
  hold(frames?: number): Tick;
  /** One of the battle's own sounds (`SE`), from a battler's side. */
  engineSe(n: number, side?: Side): void;
  /** The victory music, once. */
  victory(): void;
}

export const bare = (id: Id) => id.slice(id.indexOf(':') + 1);

export const STATUS_FROM_SIM: Record<string, StatusCondition> = { '': 'none', psn: 'poison', tox: 'toxic', brn: 'burn', par: 'paralysis', slp: 'sleep', frz: 'freeze' };
