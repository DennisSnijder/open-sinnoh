import type { GameState } from '@opensinnoh/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initAnalytics } from './analytics.ts';
import { HEARTBEAT_S, lastSavedBucket, playTimeBucket, playWatcher, STEP_NAMES } from './progress.ts';

/** The parts of a state that are read. */
const save = (over: Partial<Record<keyof GameState, unknown>> = {}) =>
  ({ badges: [], flags: {}, vars: {}, hallOfFame: { total: 0 }, pokedex: { national: false }, records: { counts: {} }, playTime: { hours: 0, minutes: 12, seconds: 0 }, player: { zone: 'platinum:MAP_HEADER_X' }, ...over }) as unknown as GameState;

let sent: { event: string; properties: Record<string, unknown> }[];
let state: GameState | null;
let ticks: number;
let visible: boolean;
let fast: boolean;
let watcher: ReturnType<typeof playWatcher>;
const seconds = (n: number, tick = true) => {
  for (let i = 0; i < n; i++) {
    if (tick) ticks += 30;
    watcher.second();
  }
};
/** The events since the last call, without what every event carries. */
const events = () => sent.splice(0).map(({ event, properties }) => [event, Object.fromEntries(Object.entries(properties).filter(([k]) => !/^(\$|(site|version|device|installed|viewport|language|linked)$)/.test(k)))]);

beforeEach(() => {
  sent = [];
  state = null;
  ticks = 0;
  visible = true;
  fast = false;
  vi.stubGlobal('navigator', { userAgent: 'TestBrowser/1', maxTouchPoints: 0, onLine: true });
  vi.stubGlobal('location', { host: 'play.opensinnoh.com' });
  vi.stubGlobal('screen', { width: 1920, height: 1080 });
  vi.stubGlobal('innerWidth', 1920);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => (sent.push(JSON.parse(init.body as string) as (typeof sent)[number]), Promise.resolve(new Response(''))));
  initAnalytics({ enabled: true, version: 'abc1234' });
  watcher = playWatcher({ playing: () => state, ticks: () => ticks, visible: () => visible, fast: () => fast, setup: () => ({ visual_style: 'cinematic', menu_style: 'modern', adventures: 'johto' }) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  initAnalytics({ enabled: false, version: 'dev' });
});

it('sends a heartbeat per 5 minutes of visible, ticking play, with how the game is played', () => {
  seconds(600); // At the title: nothing.
  state = save({ badges: ['platinum:BADGE_ID_COAL'] });
  seconds(HEARTBEAT_S - 1);
  visible = false;
  seconds(100);
  visible = true;
  seconds(50, false); // Not ticking (a stopped loop).
  expect(events()).toEqual([]);
  fast = true;
  seconds(1);
  fast = false;
  const beat = { badges: 1, hall_of_fame: 0, step: 'coal_badge', step_number: 3, visual_style: 'cinematic', menu_style: 'modern', adventures: 'johto' };
  expect(events()).toEqual([['play_heartbeat', { ...beat, speed_up: true }]]);
  seconds(HEARTBEAT_S);
  expect(events()).toEqual([['play_heartbeat', { ...beat, speed_up: false }]]);
});

it('sends each step once as it is passed, the first with the first Pokémon', () => {
  state = save();
  seconds(5);
  expect(events()).toEqual([]);
  state.vars['platinum:VAR_PLAYER_STARTER' as never] = 393;
  seconds(5);
  state.badges.push('platinum:BADGE_ID_COAL' as never);
  seconds(5);
  const at = { badges: 0, hall_of_fame: 0, play_time: '<30m' };
  expect(events()).toEqual([
    ['milestone', { ...at, step: 'starter', step_number: 1, starter: 'piplup' }],
    ['milestone', { ...at, badges: 1, step: 'coal_badge', step_number: 3 }],
  ]);
  // A step left out that comes later is sent then; one that goes back and comes again is not.
  state.flags['platinum:FLAG_HAS_POKEDEX' as never] = true;
  seconds(1);
  expect(events()).toEqual([['milestone', { ...at, badges: 1, step: 'pokedex', step_number: 2 }]]);
  delete state.flags['platinum:FLAG_HAS_POKEDEX' as never];
  seconds(1);
  state.flags['platinum:FLAG_HAS_POKEDEX' as never] = true;
  seconds(1);
  expect(events()).toEqual([]);
});

it('says nothing of what a loaded save has behind it', () => {
  state = save({ badges: ['platinum:BADGE_ID_COAL', 'platinum:BADGE_ID_FOREST'], hallOfFame: { total: 1 } });
  seconds(5);
  state = save(); // A new game.
  seconds(5);
  state = save({ badges: ['platinum:BADGE_ID_COAL'] }); // And back to another save.
  seconds(5);
  expect(events()).toEqual([]);
});

it('sends steps passed at once as one, the furthest', () => {
  state = save();
  seconds(1);
  state.badges.push(...(['COAL', 'FOREST', 'RELIC'].map((b) => `platinum:BADGE_ID_${b}`) as never[]));
  state.vars['platinum:VAR_PLAYER_STARTER' as never] = 387;
  seconds(5);
  expect(events()).toEqual([['milestone', { badges: 3, hall_of_fame: 0, play_time: '<30m', step: 'relic_badge', step_number: 6 }]]);
});

it('sends the Hall of Fame again when it is entered again, without a step', () => {
  state = save({ hallOfFame: { total: 1 }, playTime: { hours: 41, minutes: 0, seconds: 0 } });
  seconds(1);
  state.hallOfFame.total = 2;
  seconds(5);
  expect(events()).toEqual([['milestone', { badges: 0, hall_of_fame: 2, play_time: '40-80h' }]]);
});

it('counts the cheats that are on, once each, by their fixed names', () => {
  state = save({ cheats: { on: false, since: '2026-01-01', walls: true } });
  seconds(5);
  expect(events()).toEqual([]);
  state.cheats = { on: true, since: '2026-01-01', walls: true, exp: 2 };
  seconds(5);
  expect(events().map(([, p]) => p)).toEqual([{ feature: 'cheats', detail: 'on' }, { feature: 'cheats', detail: 'walls' }, { feature: 'cheats', detail: 'exp' }]);
});

it('has at most 25 steps, each with its own name', () => {
  expect(STEP_NAMES.length).toBeLessThanOrEqual(25);
  expect(new Set(STEP_NAMES).size).toBe(STEP_NAMES.length);
});

it('puts play time and the last save in coarse steps', () => {
  const at = (hours: number, minutes = 0) => playTimeBucket({ hours, minutes, seconds: 0 });
  expect([at(0, 29), at(0, 30), at(1), at(2), at(5), at(10), at(20), at(40), at(80), at(999)]).toEqual(['<30m', '30-60m', '1-2h', '2-5h', '5-10h', '10-20h', '20-40h', '40-80h', '80h+', '80h+']);
  const now = new Date(2026, 11, 30, 0, 30);
  const ago = (days: number, hour = 12) => lastSavedBucket(new Date(2026, 11, 30 - days, hour).getTime(), now);
  // By the calendar: an hour ago was yesterday. A clock that was set back is today.
  expect([ago(-3), ago(0, 0), ago(1, 23), ago(2), ago(6), ago(7), ago(28), ago(29)]).toEqual(['today', 'today', '1 day', '2-6 days', '2-6 days', '1-4 weeks', '1-4 weeks', 'longer']);
  expect(lastSavedBucket(NaN, now)).toBeUndefined();
});
