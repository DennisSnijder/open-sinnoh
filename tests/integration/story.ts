/**
 * The story on the real ROM (OPENSINNOH_NDS_ROM), headless, from a new game to the post-game: one replay per
 * checkpoint, each starting `from` the one before (anchor-key.ts lists them).
 *
 * The gate (story-*.rom.test.ts, in every ROM `pnpm test`):
 * - `describeStory`: every checkpoint replay once per seed, from the save at the end of the one before it (its chain
 *   anchor), with its own asserts, a save round trip, its tag partner and its exact stub allowlist. Its end must be
 *   the next replay's start: the same save as the stored anchor when this engine made that one (determinism, across
 *   processes). An end that moved with an older engine's anchor becomes the new one and fails: run the tests again
 *   (checkpoints-anchors.ts says why).
 * - `describeBranches`: the branch replays, the same way.
 *
 * The soak (story-*.soak.test.ts, `pnpm test:soak`; docs/testing.md says when):
 * - `describeChain`: the whole story from a new game in one run, twice. Its saves become the chain's anchors.
 * - `describeLate`: every replay started 1, 2, 5 or 15 ticks late, on seeds 1–3. The replays wait on the game
 *   (`until …`, `advance text`), not on recorded timing; this checks the replays, so run it when one is recorded or
 *   edited.
 */
import { describe, expect, it } from 'vitest';
import type { GameState } from '@opensinnoh/contracts';
import { stepsDone, type Step } from '../../packages/app/src/telemetry/progress.ts';
import { CountingStubLog, gameDriver, runReplay, type ReplayResult } from '@opensinnoh/game';
import { ROM } from '../rom.ts';
import { anchoredDriver, anchoredText, branchParent, chainAnchor, chunkParent, engineKey, M5A, M5B, M5C, M6, readReplay, saveHash, storeAnchor, storedAnchor, storyGame } from './checkpoints-anchors.ts';

/**
 * The chain's replays in order. The first plays opening → cp2 → cp3 → cp4 in one run from a new game: they count their
 * battles from the new game, which a save does not hold.
 */
export const STORY = [M5A.prefix, ...[M5A, M5B, M5C, M6].flatMap((c) => c.replays)];

/** The replay with `shift` idle ticks before its first timed line (after `from` and setup lines). */
function shifted(text: string, shift: number): string {
  if (!shift) return text;
  const lines = text.split('\n');
  const first = lines.findIndex((l) => /^(\+?\d+|until|advance|battle|grind)\s/.test(l.trim()));
  lines.splice(first, 0, `+${shift} release select  # shifted`);
  return lines.join('\n');
}

/** The partner of the first type 74/75 battle each chunk or branch replay screenshots (asserted at that screenshot). */
const PARTNERS: Record<string, string> = {
  'cp5.replay': 'platinum:TRAINER_DAWN_JUBILIFE_CITY_PIPLUP',
  'cp6.replay': 'platinum:TRAINER_CHERYL_ETERNA_FOREST',
  'cp8.replay': 'platinum:TRAINER_DAWN_VEILSTONE_CITY_PIPLUP',
  // Gender × starter (a girl with Turtwig): Lucas's Turtwig team.
  'm5-tag-jubilife-turtwig.replay': 'platinum:TRAINER_LUCAS_JUBILIFE_CITY_TURTWIG',
  'm5-eterna-forest-chimchar.replay': 'platinum:TRAINER_CHERYL_ETERNA_FOREST',
  'm5-tag-riley.replay': 'platinum:TRAINER_RILEY_IRON_ISLAND',
  'm5-spear-pillar-chimchar.replay': 'platinum:TRAINER_RIVAL_SPEAR_PILLAR_CHIMCHAR',
  'cp20.replay': 'platinum:TRAINER_RIVAL_FIGHT_AREA_PIPLUP',
};

const ALL = [1, 2, 3];
/**
 * The stand-ins each replay meets (no stub on the path except a listed allowlist): logged stubs, protocol
 * lines without a message and presentation stubs, by the seeds that meet them (a move animation only where a seed's
 * battles draw that move). docs/research/story-cp5-19.md "Stub allowlist" gives each one's reason. A run
 * that meets a stub not listed for its seed fails, and so does one that no longer meets a listed stub, so the list
 * stays honest.
 */
const STUBS: Record<string, Record<string, readonly number[]>> = {
  // From a new game, so the opening's: the step flag is not modelled, and a script adds an object whose id is taken.
  'cp4.replay': { 'duplicate-local-id': [1, 2, 3], 'stub:set_step_flag': [1, 2, 3] },
  'cp5.replay': {
  },
  'cp6.replay': {
  },
  'cp7.replay': {
  },
  'cp8.replay': {
  },
  // M5b (docs/research/story-cp5-19.md §"Stub allowlist (M5b)").
  'cp9.replay': {
  },
  'cp10.replay': {
  },
  'cp11.replay': {
  },
  'cp12.replay': {
  },
  'cp13.replay': {
  },
  'm5-cheryl-detach.replay': {},
  'm5-eterna-egg-declined.replay': {},
  'm5-tag-jubilife-lost.replay': {},
  'm5-tag-jubilife-turtwig.replay': {},
  'm5-eterna-forest-chimchar.replay': {},
  'm5-route-207-lucas.replay': {},
  'm5-rival-209-chimchar.replay': {},
  // M5b branches.
  'm5-rival-pastoria-turtwig.replay': {},
  'm5-valor-lakefront-chimchar.replay': {},
  'm5-canalave-chimchar.replay': {},
  'm5-library-lucas.replay': {},
  'm5-lake-verity-lucas.replay': {},
  'm5-lake-acuity-turtwig.replay': {},
  'm5-tag-riley.replay': {},
  // M5c (docs/research/story-cp5-19.md §"Stub allowlist (M5c)").
  'cp14.replay': {
  },
  'm5-galactic-hq-chimchar.replay': {},
  'm5-spear-pillar-chimchar.replay': {},
  'cp15-dw-cyrus.replay': {
    'battle:wild-flee': ALL,
  },
  'cp15-giratina-room.replay': {},
  'cp15.replay': {
    'battle:wild-flee': ALL,
  },
  'm5-dw-cyrus-lost.replay': {},
  'm5-giratina-caught.replay': {},
  'm5-giratina-fled.replay': {},
  'cp16.replay': {
    'battle:wild-flee': ALL,
  },
  'cp17.replay': {
    'battle:wild-flee': ALL,
  },
  'cp18.replay': {
  },
  'cp19.replay': {
  },
  // M6 (docs/research/story-cp20-24.md §"Stub allowlist").
  'cp20.replay': {
    'battle:wild-flee': ALL,
  },
  'cp21a.replay': {
  },
  'cp21b.replay': {
  },
  'cp21c.replay': {
  },
  'cp21d.replay': {
  },
  'cp21e.replay': {
  },
  'cp21f.replay': {
  },
  'cp22.replay': {
    'battle:wild-flee': ALL,
  },
  'cp23a.replay': {
  },
  'cp23b.replay': {
    'battle:wild-flee': ALL,
  },
  'cp24.replay': {
    'battle:wild-flee': ALL,
  },
};

/** The stubs `log` met on `file`'s run on `seed` are exactly its allowlist's for that seed. */
function expectStubs(file: string, seed: number, log: CountingStubLog): void {
  const allowed = STUBS[file];
  if (!allowed) throw new Error(`${file}: no stub allowlist (STUBS)`);
  const met = log.report().map((s) => s.key).sort();
  const listed = Object.keys(allowed).filter((k) => allowed[k]!.includes(seed)).sort();
  expect(met, `${file} seed ${seed}: the stubs met are its allowlist's (unlisted: ${met.filter((k) => !listed.includes(k)).join(', ') || 'none'}; listed, not met: ${listed.filter((k) => !met.includes(k)).join(', ') || 'none'})`).toEqual(listed);
}

interface Played {
  result: ReplayResult;
  log: CountingStubLog;
  partner: string | undefined;
  /** The save it started from; null from a new game. */
  start: string | null;
  /** The steps the counts have (telemetry/progress.ts) passed on the way, as they came. */
  steps: Step[];
  /** The save at its end (the runner's round trip makes it). */
  end: string;
}

/** One replay on `seed`, once, from its parent's anchor (or a new game), with every replay it plays `shift` ticks late. */
async function play(file: string, seed: number, shift = 0): Promise<Played> {
  const parent = branchParent(file);
  const start = parent ? await chainAnchor(parent, seed) : null;
  const log = new CountingStubLog(() => {});
  const game = storyGame(seed, log);
  const base = gameDriver(game);
  let partner: string | undefined;
  let end = '';
  const before = start === null ? [] : stepsDone((JSON.parse(start) as { state: GameState }).state);
  const steps: Step[] = [];
  const tick = game.tick.bind(game);
  Object.assign(game, {
    tick: (...args: Parameters<typeof tick>) => {
      tick(...args);
      for (const step of stepsDone(game.state)) if (!before.includes(step) && !steps.includes(step)) steps.push(step);
    },
  });
  const driver = { ...(start === null ? base : anchoredDriver(base, start)), save: () => (end = base.save() as string) };
  const result = await runReplay(driver, shifted(parent ? anchoredText(file, parent) : readReplay(file), shift), {
    registries: game.registries,
    seed,
    name: file,
    repeat: false,
    resolve: (f) => ({ name: f, text: shifted(readReplay(f), shift) }),
    beforeLine(line) {
      if (line.action.type === 'screenshot') partner ??= game.battleSetup()?.partner;
    },
  });
  return { result, log, partner, start, steps, end };
}

/** The steps the counts have (telemetry/progress.ts) that each of the chain's replays passes, in order; the ones not here pass none. */
export const STEPS: Record<string, readonly Step[]> = {
  'cp4.replay': ['starter', 'pokedex', 'coal_badge'],
  'cp5.replay': ['valley_windworks'],
  'cp6.replay': ['forest_badge'],
  'cp7.replay': ['relic_badge'],
  'cp8.replay': ['cobble_badge'],
  'cp9.replay': ['fen_badge'],
  'cp11.replay': ['mine_badge'],
  'cp13.replay': ['icicle_badge'],
  'cp14.replay': ['galactic_hq'],
  'cp15-dw-cyrus.replay': ['spear_pillar'],
  'cp15.replay': ['distortion_world'],
  'cp16.replay': ['beacon_badge'],
  'cp17.replay': ['victory_road'],
  'cp19.replay': ['hall_of_fame'],
  'cp20.replay': ['battle_zone'],
  'cp21f.replay': ['national_pokedex'],
  'cp22.replay': ['stark_mountain'],
};

const stubs = (log: CountingStubLog) => log.report().map((s) => `${s.key}×${s.count}`).join(', ');

async function expectPlays(file: string, seed: number): Promise<Played> {
  const t0 = Date.now();
  const played = await play(file, seed);
  const { result, log, partner, steps } = played;
  console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts, ${Date.now() - t0} ms; steps ${steps.join(', ') || 'none'}; stubs ${stubs(log)}`);
  expect(result.error).toBeUndefined();
  expect(result).toMatchObject({ ok: true, roundTrip: 'identical' });
  if (PARTNERS[file]) expect(partner).toBe(PARTNERS[file]);
  if (STORY.includes(file)) expect(steps).toEqual(STEPS[file] ?? []);
  expectStubs(file, seed, log);
  return played;
}

/** `file`'s end is the start of the replay after it: it must be the stored anchor. One that an older engine made is replaced, and the run fails. */
function linkEnd(file: string, seed: number, { start, end }: Played): void {
  const stored = storedAnchor(file, seed);
  if (stored?.save === end) {
    if (stored.engine !== engineKey()) storeAnchor(file, seed, start, end);
    return;
  }
  if (stored?.engine === engineKey() && stored.start === (start === null ? null : saveHash(start)))
    expect((JSON.parse(end) as { state: GameState }).state, `${file} seed ${seed}: the same engine from the same start ended in another state (not deterministic)`).toEqual((JSON.parse(stored.save) as { state: GameState }).state);
  storeAnchor(file, seed, start, end);
  if (stored) throw new Error(`${file} seed ${seed}: passed, but its end moved, so the replay after it has not been played from there yet. Its new end is stored: run the story tests again (pnpm test:soak plays the whole chain at once).`);
}

/** Checkpoint replays (`STORY`) on `seed`, each once from its anchor. */
export function describeStory(files: readonly string[], seed: number): void {
  describe.skipIf(!ROM)(`the story, seed ${seed} (OPENSINNOH_NDS_ROM)`, () => {
    for (const file of files)
      it(`${file} passes from ${branchParent(file) ? `the ${branchParent(file)} anchor` : 'a new game'}, round-trips its save and ends where the next replay starts`, async () => {
        linkEnd(file, seed, await expectPlays(file, seed));
      }, 1_800_000);
  });
}

/** Branch replays on `seeds`, each once from its parent's anchor. */
export function describeBranches(files: readonly string[], seeds: readonly number[] = [1]): void {
  describe.skipIf(!ROM)('story branches from the chain anchors (OPENSINNOH_NDS_ROM)', () => {
    for (const file of files)
      for (const seed of seeds)
        it(`${file} passes from the ${branchParent(file)} anchor on seed ${seed} and round-trips its save`, async () => {
          await expectPlays(file, seed);
        }, 1_800_000);
  });
}

/** Every story replay from its anchor, started `shift` ticks late (the first with every replay in its chain late). */
export function describeLate(seed: number, shift: number): void {
  describe.skipIf(!ROM)(`the story started ${shift} ticks late, seed ${seed} (OPENSINNOH_NDS_ROM)`, () => {
    for (const file of STORY)
      it(`${file} passes started ${shift} ticks late`, async () => {
        expect((await play(file, seed, shift)).result.error).toBeUndefined();
      }, 1_800_000);
  });
}

/**
 * The whole story from a new game in one run on `seed`, twice (determinism). It saves at each chunk replay's
 * `+0 reload`: those saves are the anchors of the chain, stored here as this engine's, and each replay played alone
 * from its anchor must end in the next one (`describeStory`, which the soak runs after it).
 */
export function describeChain(seed: number): void {
  describe.skipIf(!ROM)(`the story in one run (OPENSINNOH_NDS_ROM)`, () => {
    it(`${STORY.at(-1)} from a new game on seed ${seed}, twice, and every replay alone from its save ends in the chain's next`, async () => {
      const file = STORY.at(-1)!;
      const game = storyGame(seed);
      const base = gameDriver(game);
      const runs: string[][] = [];
      const save = () => {
        const json = base.save() as string;
        runs.at(-1)!.push(json);
        return json;
      };
      const result = await runReplay({ ...base, reset: (s) => (runs.push([]), base.reset(s)), save }, readReplay(file), { registries: game.registries, seed, name: file, resolve: (f) => ({ name: f, text: readReplay(f) }) });
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({ determinism: 'identical', roundTrip: 'identical' });
      // The third reset is the round trip's: the first two runs' saves are the same.
      expect(runs[1]!.slice(0, runs[0]!.length)).toEqual(runs[0]);
      const saves = runs[1]!;
      let from = 0;
      for (const [i, replay] of STORY.entries()) {
        const played = await play(replay, seed);
        expect(played.result.error).toBeUndefined();
        const next = STORY[i + 1];
        // A replay that stages its start with setup lines (cp15's set team) saves nothing at its start.
        if (next === undefined || chunkParent(next)) {
          const at = saves.indexOf(played.end, from);
          expect(at, `${replay} alone from its anchor ends in one of the chain's saves, after the one before`).toBeGreaterThanOrEqual(0);
          from = at + 1;
        }
        storeAnchor(replay, seed, played.start, played.end);
      }
    }, 3_600_000);
  });
}

/**
 * M5a branch replays: each from its parent's anchor, like the chunk's replays; the last four use
 * another starter or gender, one per chunk replay (cp5…cp8).
 */
export const M5A_BRANCHES = [
  'm5-cheryl-detach.replay',
  'm5-eterna-egg-declined.replay',
  'm5-tag-jubilife-lost.replay',
  'm5-tag-jubilife-turtwig.replay',
  'm5-eterna-forest-chimchar.replay',
  'm5-route-207-lucas.replay',
  'm5-rival-209-chimchar.replay',
];

/**
 * M5b branch replays: one per chunk replay (cp9…cp13) with another starter or gender, each staged
 * from its parent's anchor; cp11 has two (the way in with Barry, and the library). Then the optional Riley tag.
 */
export const M5B_BRANCHES = [
  'm5-rival-pastoria-turtwig.replay',
  'm5-valor-lakefront-chimchar.replay',
  'm5-canalave-chimchar.replay',
  'm5-library-lucas.replay',
  'm5-lake-verity-lucas.replay',
  'm5-lake-acuity-turtwig.replay',
  'm5-tag-riley.replay',
];

/**
 * M5c branch replays, each with another starter and gender: cp14's end staged from the cp13 anchor,
 * and cp15's Spear Pillar (Barry's partner party by the starter) staged from the cp14 anchor.
 */
export const M5C_BRANCHES = ['m5-galactic-hq-chimchar.replay', 'm5-spear-pillar-chimchar.replay'];

/** CP15's other ends: Cyrus's battle lost, Giratina caught and Giratina fled from. */
export const M5C_ENDINGS = ['m5-dw-cyrus-lost.replay', 'm5-giratina-caught.replay', 'm5-giratina-fled.replay'];
