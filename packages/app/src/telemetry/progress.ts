/**
 * What is counted while playing (analytics.ts): how far the save has come, and every few minutes that it goes on.
 *
 * How far is a short list of steps nearly everyone passes in this order, read from the flags, vars, badges and records the
 * game has anyway (the start menu's objective reads the same ones, game own-objectives.ts). Nothing is kept in the save for it.
 */
import { cheatsNow, CHEAT_SWITCHES, type GameState } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { TOWER_RECORDS } from '@opensinnoh/services';
import { feature, track } from './analytics.ts';

const flag = (name: string) => (s: GameState) => s.flags[name as Id] === true;
const reached = (name: string, value: number) => (s: GameState) => (s.vars[name as Id] ?? 0) >= value;
const badge = (name: string) => (s: GameState) => s.badges.includes(`platinum:BADGE_ID_${name}` as Id);
/** Johto's badges are HeartGold's. */
const johtoBadges = (n: number) => (s: GameState) => s.badges.filter((b) => b.startsWith('hgss:')).length >= n;

/** The steps in order; a step's number is its place from 1. New ones go where they belong, which moves the numbers after them. */
const STEPS = [
  ['starter', reached('platinum:VAR_PLAYER_STARTER', 1)],
  ['pokedex', flag('platinum:FLAG_HAS_POKEDEX')],
  ['coal_badge', badge('COAL')],
  ['valley_windworks', reached('platinum:VAR_VALLEY_WINDWORKS_STATE', 2)],
  ['forest_badge', badge('FOREST')],
  ['relic_badge', badge('RELIC')],
  ['cobble_badge', badge('COBBLE')],
  ['fen_badge', badge('FEN')],
  ['mine_badge', badge('MINE')],
  ['icicle_badge', badge('ICICLE')],
  ['galactic_hq', flag('platinum:FLAG_FREED_GALACTIC_HQ_POKEMON')],
  ['spear_pillar', reached('platinum:VAR_SPEAR_PILLAR_STATE', 3)],
  ['distortion_world', reached('platinum:VAR_EXITED_DISTORTION_WORLD_STATE', 1)],
  ['beacon_badge', badge('BEACON')],
  ['victory_road', flag('platinum:FLAG_FIRST_ARRIVAL_VICTORY_ROAD')],
  ['hall_of_fame', (s) => s.hallOfFame.total > 0],
  // After the story, in the order the game leads there; a player may leave one out.
  ['battle_zone', flag('platinum:FLAG_SAILED_TO_BATTLE_ZONE')],
  ['national_pokedex', (s) => s.pokedex.national],
  ['stark_mountain', flag('platinum:FLAG_ARRESTED_CHARON_STARK_MOUNTAIN')],
  // A streak long enough for Battle Points, in any of the five buildings.
  ['frontier_streak', (s) => (s.records.counts[TOWER_RECORDS.bpReceived] ?? 0) > 0],
  ['johto', flag('johto:FLAG_LANDED')],
  ['johto_badge_1', johtoBadges(1)],
  ['johto_badge_3', johtoBadges(3)],
  ['johto_badge_5', johtoBadges(5)],
  ['johto_badge_8', johtoBadges(8)],
] as const satisfies [string, (s: GameState) => boolean][];

export type Step = (typeof STEPS)[number][0];
export const STEP_NAMES: readonly Step[] = STEPS.map(([name]) => name);

/** The steps a save is past, in order. */
export const stepsDone = (state: GameState): Step[] => STEPS.filter(([, done]) => done(state)).map(([name]) => name);

/** The step as an event has it; a save before the first one is at `none`, 0. */
export const stepProps = (step: Step | undefined): { step: Step | 'none'; step_number: number } => ({ step: step ?? 'none', step_number: step ? STEP_NAMES.indexOf(step) + 1 : 0 });

/** The three first Pokémon by the number their var has (decomp VAR_PLAYER_STARTER holds the species). */
const STARTERS: Readonly<Record<number, string>> = { 387: 'turtwig', 390: 'chimchar', 393: 'piplup' };
/** The first Pokémon; none when a mod has put another one there. */
export const starterOf = (state: GameState): string | undefined => STARTERS[state.vars['platinum:VAR_PLAYER_STARTER' as Id] ?? 0];

/** The save's play time in coarse steps. */
export function playTimeBucket({ hours, minutes }: GameState['playTime']): string {
  if (hours < 1) return minutes < 30 ? '<30m' : '30-60m';
  return hours < 2 ? '1-2h' : hours < 5 ? '2-5h' : hours < 10 ? '5-10h' : hours < 20 ? '10-20h' : hours < 40 ? '20-40h' : hours < 80 ? '40-80h' : '80h+';
}

/** How many days ago (by the device's calendar) the save was written, in coarse steps; undefined when it does not say. */
export function lastSavedBucket(savedAt: number, now: Date): string | undefined {
  if (Number.isNaN(savedAt)) return undefined;
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const days = day(now) - day(new Date(savedAt));
  return days < 1 ? 'today' : days < 2 ? '1 day' : days < 7 ? '2-6 days' : days <= 28 ? '1-4 weeks' : 'longer';
}

/** What a save says about itself when it is played: `game_continue` and `play_heartbeat` have it. */
export const saveProps = (state: GameState) => ({ badges: state.badges.length, hall_of_fame: state.hallOfFame.total, ...stepProps(stepsDone(state).at(-1)) });

/** Seconds of active play per `play_heartbeat`. */
export const HEARTBEAT_S = 300;

export interface PlayDeps {
  /** The state of the game being played (a new object after a load or a reset), or null at the title. */
  playing(): GameState | null;
  /** Game ticks so far: a second counts as play only when the loop ticked (not paused, not crashed). */
  ticks(): number;
  visible(): boolean;
  /** The game runs faster than normal right now. */
  fast(): boolean;
  /** How the player has the game set up. */
  setup(): { visual_style: string; menu_style: string; adventures: string };
}

/**
 * Called once a second: a `play_heartbeat` per HEARTBEAT_S seconds of visible, ticking play, a `milestone` when a step is
 * passed or the number of badges or Hall of Fame entries changes, and the cheats that are on. A loaded or new game is only
 * looked at, whatever it has behind it. Steps passed at once (a cheat, a mod) are one `milestone`, with the furthest.
 */
export function playWatcher(deps: PlayDeps): { second(): void } {
  let active = 0;
  let sped = false;
  let lastTicks = deps.ticks();
  let state: GameState | null = null;
  let passed = new Set<Step>();
  let counts = '';
  return {
    second() {
      const ticks = deps.ticks();
      const ticked = ticks !== lastTicks;
      lastTicks = ticks;
      const s = deps.playing();
      if (!s) return;
      const loaded = s !== state;
      state = s;
      const done = stepsDone(s);
      const step = done.filter((d) => !passed.has(d)).at(-1);
      const now = `${s.badges.length}/${s.hallOfFame.total}`;
      if (!loaded && (step || now !== counts))
        track('milestone', { badges: s.badges.length, hall_of_fame: s.hallOfFame.total, play_time: playTimeBucket(s.playTime), ...(step ? stepProps(step) : {}), ...(step === 'starter' ? { starter: starterOf(s) } : {}) });
      passed = new Set(loaded ? done : [...passed, ...done]);
      counts = now;
      const cheats = cheatsNow(s);
      if (cheats) for (const c of ['on', ...CHEAT_SWITCHES.filter((k) => cheats[k]), ...(cheats.exp ? ['exp'] : [])]) feature('cheats', c);
      if (!ticked || !deps.visible()) return;
      sped ||= deps.fast();
      if (++active % HEARTBEAT_S) return;
      track('play_heartbeat', { ...saveProps(s), ...deps.setup(), speed_up: sped });
      sped = false;
    },
  };
}
