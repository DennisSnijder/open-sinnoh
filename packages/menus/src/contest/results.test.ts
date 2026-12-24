/**
 * The final results (decomp ContestFinalScoring_*; docs/research/contests.md §8) on the fixture pack: the order of the
 * MC's lines, the bars and places with their sounds, the winner's entrance and the end.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { setupPokemon, type ContestResult, type ContestResultsView, type ContestSession } from '@opensinnoh/contracts';
import { readPackFolder, type Id } from '@opensinnoh/core';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { contestResults } from './results.ts';

const RESULT: ContestResult = {
  points: [[90, 50, 20, 0], [10, 20, 30, 0], [0, 100, 0, 0]],
  bars: [[54, 30, 12, 0], [6, 12, 18, 0], [0, 60, 0, 0]],
  totals: [100, 170, 50, 0],
  placements: [1, 0, 2, 3],
};

/** Runs the scene to its end, the player answering each message `answer` ticks after it comes up. */
function play(answer: number, result = RESULT) {
  const root = join(import.meta.dirname, '../../../../packs/fixture');
  const { registries, loaded } = loadGamePacks([readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture')]);
  const state = newGameState([...registries.newGame.values()][0]!, registries, loaded.order, 1);
  const entrants = [0, 1, 2, 3].map((id) => ({ trainerName: `T${id}`, mon: { ...setupPokemon(state, registries, 0, 'fixture:SPECIES_MOSSLET' as Id, 10), nickname: `M${id}` } }));
  const log: [number, string][] = [];
  const views: ContestResultsView[] = [];
  let tick = 0;
  let until = 0;
  let draws = 0;
  const note = (s: string) => void log.push([tick, s]);
  const results = contestResults({
    registries,
    session: { entrants } as unknown as ContestSession,
    result,
    headings: ['A', 'B', 'C', 'D'],
    rng: () => (draws++ * 7919) & 0xffff,
    say: (text, ...slots) => (note([text.replace('ContestResults_Text_', ''), ...slots].join(' ')), (until = tick + answer)),
    talking: () => tick < until,
    bgm: (n) => note(n),
    fadeOutBgm: (n) => note(`fade ${n}`),
    se: (n) => note(n),
    stopSe: (n) => note(`stop ${n}`),
    cry: (_s: Id, form) => note(`cry ${form}`),
    crying: () => false,
  });
  for (let done = false; !done; ) {
    tick++;
    done = results.step();
    views.push(results.view());
    if (tick > 5000) throw new Error('the results never end');
  }
  return { log, views, names: log.map(([, s]) => s).filter((s) => s !== 'SEQ_SE_DP_KATI'), at: (s: string) => log.find(([, x]) => x === s)![0] };
}

it('says and plays the DS\'s order: the hall, the three rounds, the places, the winner', () => {
  const { names } = play(10);
  const round = (name: string) => [name, 'SEQ_SE_DP_CON_033', 'SEQ_SE_PL_CON_034', 'SEQ_SE_DP_CON_032', 'stop SEQ_SE_PL_CON_034'];
  expect(names).toEqual([
    'SEQ_CON_TEST', 'SEQ_SE_DP_CON_007', 'JudgingCompleted', 'fade 30',
    'SEQ_CO_KEKKA', 'AnnounceIndividualCategories',
    ...round('VisualCompetitionResults'), ...round('DanceCompetitionResults'), ...round('ActingCompetitionResults'),
    ...Array.from({ length: 4 }, () => 'SEQ_SE_DP_DECIDE'),
    // Contestant 1 is entry No. 3.
    'TheWinnerIs 3 T1 M1', 'SEQ_CO_FANFA', 'SEQ_SE_DP_CON_007', 'cry 0', 'fade 90',
  ]);
});

it('grows each round\'s bars a px a tick, all rows at once, and shows the round\'s points once they are grown', () => {
  const { views } = play(10);
  const first = views.findIndex((v) => v.rows[3]!.bars[0]?.length === 1);
  // Rows are the entries 1 to 4: contestants 3 to 0.
  expect(views[first]!.rows.map((r) => [r.entry, r.mon, r.bars[0]!.length])).toEqual([[1, 'M3', 0], [2, 'M2', 1], [3, 'M1', 1], [4, 'M0', 1]]);
  expect(views[first + 29]!.rows.map((r) => r.bars[0]!.length)).toEqual([0, 12, 30, 30]);
  expect(views[first + 52]!.rows[3]!.points[0]).toBeNull();
  const last = views.at(-1)!;
  expect(last.rows.map((r) => r.bars.map((b) => b.length))).toEqual([[0, 0, 0], [12, 18, 0], [30, 12, 60], [54, 6, 0]]);
  expect(last.rows.map((r) => [r.points, r.total, r.place])).toEqual([[[0, 0, 0], 0, 3], [[20, 30, 0], 50, 2], [[50, 20, 100], 170, 0], [[90, 10, 0], 100, 1]]);
});

it('places the last first, then opens the band on the winner, and ends in white', () => {
  const { views, log } = play(10);
  const order = [3, 2, 1, 0].map((p) => views.findIndex((v) => v.rows.some((r) => r.place === p)));
  expect(order.map((t, i) => t - order[Math.max(0, i - 1)]!)).toEqual([0, 33, 33, 33]);
  const open = views.findIndex((v) => v.band > 0);
  expect(views.slice(open, open + 13).map((v) => v.band)).toEqual([4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 48]);
  expect(views[open]!.confetti.length).toBeGreaterThanOrEqual(8);
  const cry = log.find(([, s]) => s.startsWith('cry'))![0];
  expect(views[cry - 1]!.winner).toEqual({ row: 2, x: 128 });
  expect(Math.max(...views.map((v) => v.confetti.length))).toBeLessThanOrEqual(48);
  expect(views.at(-1)).toMatchObject({ scene: 'board', fade: { color: 'white', level: 16 }, confetti: [] });
});

it('flashes the cameras only in the hall, and waits for the player at every message', () => {
  const quick = play(10);
  const slow = play(200);
  const flashes = slow.log.filter(([, s]) => s === 'SEQ_SE_DP_KATI').map(([t]) => t);
  // Unk_ov17_02254AB4: 20, 35, 8 … ticks after the last flash has gone.
  expect(flashes.slice(1, 4).map((t, i) => t - flashes[i]!)).toEqual([42, 15, 37]);
  expect(slow.views.filter((v) => v.flash).every((v) => v.scene === 'hall')).toBe(true);
  expect(slow.views.length - quick.views.length).toBeGreaterThanOrEqual(6 * 190);
});

it('a round without points has no growing sound', () => {
  const { names } = play(1, { ...RESULT, bars: [[0, 0, 0, 0], ...RESULT.bars.slice(1)] });
  expect(names.slice(names.indexOf('VisualCompetitionResults'), names.indexOf('DanceCompetitionResults'))).toEqual(['VisualCompetitionResults', 'SEQ_SE_DP_CON_033', 'stop SEQ_SE_PL_CON_034']);
});
