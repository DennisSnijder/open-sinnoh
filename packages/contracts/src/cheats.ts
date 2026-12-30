/**
 * Cheats (OpenSinnoh, not Platinum; docs/decisions.md): what the player turned on for this save on the Cheats page. The
 * switches live in the save, and what they change is read there and nowhere else, so a replay plays back with them.
 */
import type { Id } from '@opensinnoh/core';
import type { Item } from './records.ts';
import type { GameState } from './state.ts';

export interface Cheats {
  /** The main switch: off, none works and the choices stay. */
  on: boolean;
  /** The game clock's day they were first turned on. */
  since: string;
  /** Walls and people do not stop the player; water, the edge of the map and jumps still do. */
  walls?: true;
  /** No battles in grass, caves and water. */
  noWild?: true;
  /** Every ball that may be thrown catches. */
  catch?: true;
  /** Wild Pokémon are shiny (not the roamers, whose values are in the save). */
  shiny?: true;
  /** Experience from battles, times this. */
  exp?: 2 | 4;
}
export type CheatSwitch = 'walls' | 'noWild' | 'catch' | 'shiny';
export const CHEAT_SWITCHES: readonly CheatSwitch[] = ['walls', 'noWild', 'catch', 'shiny'];

/** The Battle Frontier's facilities, where no cheat works: a challenge is what its rules say. */
const FACILITY = /:MAP_(HEADER_)?BATTLE_(TOWER|FACTORY|HALL|CASTLE|ARCADE)(_|$)/;
export const cheatsPaused = (state: Pick<GameState, 'player'>): boolean => FACILITY.test(state.player.zone);

/** The cheats that work now; null while they are off, or paused. */
export const cheatsNow = (state: GameState): Readonly<Cheats> | null => (state.cheats?.on && !cheatsPaused(state) ? state.cheats : null);

/** What "Get an item" never gives: what the story counts on (key items and HMs), mail (it carries a message), the balls of one place, and number 0. */
const POCKETS_KEPT = new Set(['key_items', 'mail']);
const BALLS_KEPT = /:ITEM_(SAFARI|SPORT|PARK)_BALL$/;
export const cheatItem = (item: Item): boolean => !item.preventToss && item.sourceIndex !== 0 && !POCKETS_KEPT.has(item.pocket) && !BALLS_KEPT.test(item.id);
/** The most of an item the page gives at a time. */
export const CHEAT_ITEMS_MAX = 99;

/**
 * What the Cheats page asks of the Options app (`cheat:<verb>…` taps, `InputFrame.tap`), which is how a recording has them:
 * `on`, `off`, `set:<switch>:<0|1>`, `set:exp:<1|2|4>`, `heal`, `money:<n>`, `item:<n>:<id>`, `center`.
 */
export type CheatTap = { do: 'on' | 'off' | 'heal' | 'center' } | { do: 'set'; key: CheatSwitch; on: boolean } | { do: 'exp'; times: 1 | 2 | 4 } | { do: 'money'; amount: number } | { do: 'item'; item: Id; count: number };

export function cheatTapId(t: CheatTap): string {
  switch (t.do) {
    case 'set': return `cheat:set:${t.key}:${t.on ? 1 : 0}`;
    case 'exp': return `cheat:set:exp:${t.times}`;
    case 'money': return `cheat:money:${t.amount}`;
    case 'item': return `cheat:item:${t.count}:${t.item}`;
    default: return `cheat:${t.do}`;
  }
}

/** A tap read back; null when it is none of these. */
export function readCheatTap(tap: string): CheatTap | null {
  const [, verb, a = '', b = ''] = /^cheat:([a-z]+)(?::([^:]+))?(?::(.+))?$/.exec(tap) ?? [];
  if (verb === 'on' || verb === 'off' || verb === 'heal' || verb === 'center') return { do: verb };
  if (verb === 'set' && a === 'exp' && /^[124]$/.test(b)) return { do: 'exp', times: Number(b) as 1 | 2 | 4 };
  if (verb === 'set' && (CHEAT_SWITCHES as readonly string[]).includes(a) && /^[01]$/.test(b)) return { do: 'set', key: a as CheatSwitch, on: b === '1' };
  if (verb === 'money' && /^\d{1,6}$/.test(a)) return { do: 'money', amount: Number(a) };
  if (verb === 'item' && /^\d{1,2}$/.test(a) && b) return { do: 'item', item: b as Id, count: Number(a) };
  return null;
}
