/**
 * The contest app (decomp FieldTask_RunContest / FieldTask_RunPracticeCompetition, ov17 ContestFinalScoring): the
 * competition's rounds one after the other through the round seam (rounds.ts), then for a full contest the final
 * scoring and its scene (results.ts). A practice ends after its one round with the player's placement. Everything the
 * app decides is written to `GameState.contest` for the script (placements, the player's outfit).
 */
import { baseNs, baseSequence, CONTEST_COMPETITION, CONTEST_ROUNDS, type ContestRawScores, type ContestRound, type ContestRoundKind, type ContestSession, type ContestView } from '@opensinnoh/contracts';
import { conditionPoints, contestRandom, finalResult, practicePlacement } from '@opensinnoh/services';
import type { Id } from '@opensinnoh/core';
import { menuSe, type MenuContext } from '../context.ts';
import { Dialog } from '../dialog.ts';
import type { Screen, Step } from '../stack.ts';
import { contestResults, RESULTS_TEXTS, type ContestResults } from './results.ts';
import { createContestRound } from './rounds.ts';

/** The BGM the contest opens with, by SDAT index: SEQ_CON_TEST (CONTEST_DRESSING_ROOM_sseq). */
const BGM_ROUNDS = 1135;
/** TEXT_BANK_CONTEST_TEXT names: COOL CONTEST …, NORMAL RANK …, PRACTICE, CONTEST. */
const TYPE_NAMES = ['Contest_Text_CoolContest', 'Contest_Text_BeautyContest', 'Contest_Text_CuteContest', 'Contest_Text_SmartContest', 'Contest_Text_ToughContest'];
const RANK_NAMES = ['Contest_Text_NormalRank', 'Contest_Text_GreatRank', 'Contest_Text_UltraRank', 'Contest_Text_MasterRank'];
/** The results' columns, read out by screen readers. */
const HEADINGS = ['Lantern_Contest_Visual', 'Lantern_Contest_Dance', 'Lantern_Contest_Acting', 'Lantern_Contest_Total'];
/** The names the contest app reads (checked with the menus' strings). */
export const CONTEST_APP_TEXTS = [...TYPE_NAMES, ...RANK_NAMES, 'Contest_Text_Practice', 'Contest_Text_Contest', ...RESULTS_TEXTS, ...HEADINGS];

/** The rounds a competition runs (decomp FieldTask_RunContest: all three; a practice its one). */
export function competitionRounds(competition: number): ContestRoundKind[] {
  switch (competition) {
    case CONTEST_COMPETITION.full:
      return [...CONTEST_ROUNDS];
    case CONTEST_COMPETITION.practiceVisual:
      return ['visual'];
    case CONTEST_COMPETITION.practiceDance:
      return ['dance'];
    case CONTEST_COMPETITION.practiceActing:
      return ['acting'];
  }
  throw new Error(`contest: competition ${competition} is not offline play`);
}

export function contestScreen(ctx: MenuContext): Screen {
  const t = ctx.text;
  const s = (): ContestSession => {
    const c = ctx.state.contest;
    if (!c) throw new Error('contest app: no contest runs');
    return c;
  };
  const session = s();
  const sound = ctx.host.sound;
  const play = (n: number) => {
    const id = baseSequence(ctx.registries, n);
    if (id) sound?.playBgm(id);
    else ctx.log.stub('audio:sequence-missing', `no sequence with sourceIndex ${n} in the packs: not played`);
  };
  const dialog = new Dialog(t.t('yes'), t.t('no'), (n) => menuSe(ctx, n));
  const kinds = competitionRounds(session.competition);
  // Decomp ov17_0223F374: the condition points, from the entrants' Pokémon as they entered.
  const scores: ContestRawScores = { condition: session.entrants.map((e) => conditionPoints(ctx.registries, e.mon, session.type)), dressUp: null, dance: null, acting: null };
  session.scores = scores;
  let index = 0;
  let round: ContestRound | null = null;
  let results: ContestResults | null = null;
  let finished = false;
  if (sound) play(BGM_ROUNDS);

  const startRound = () => {
    round = createContestRound(kinds[index]!, { session: s(), registries: ctx.registries, state: ctx.state, host: ctx.host, log: ctx.log, rng: () => contestRandom(s()) });
  };
  startRound();

  const close = (): Step => {
    const bgm = sound?.effectiveBgm(ctx.state.player.zone) ?? null;
    if (bgm) sound?.playBgm(bgm);
    return { close: { app: 'contest' } };
  };
  /** A sequence by symbol, if the packs have it. */
  const named = (name: string, then: (id: Id) => void) => {
    const id = `${baseNs(ctx.registries)}:${name}` as Id;
    if (ctx.registries.sequences.has(id)) then(id);
    else ctx.log.stub('audio:sequence-missing', `no sequence ${id} in the packs: not played`);
  };
  const showResults = () => {
    const sess = s();
    sess.result = finalResult(scores, sess.rank, sess.competition, () => contestRandom(sess));
    sess.placement = sess.result.placements[0]!;
    results = contestResults({
      registries: ctx.registries,
      session: sess,
      result: sess.result,
      headings: HEADINGS.map((h) => t.message(h)),
      rng: () => contestRandom(sess),
      say: (text, ...slots) => void dialog.say(t.messagePages(text, ...slots)),
      talking: () => dialog.active,
      bgm: (n) => named(n, (id) => sound?.playBgm(id)),
      fadeOutBgm: (ticks) => sound?.fadeOutBgm(0, ticks),
      se: (n) => named(n, (id) => sound?.playSe(id)),
      stopSe: (n) => named(n, (id) => sound?.stopSe(id)),
      cry: (species, form) => sound?.playCry(species, form),
      crying: () => sound?.cryPlaying() ?? false,
    });
  };
  const finishRound = (out: NonNullable<ReturnType<ContestRound['step']>>): Step => {
    const sess = s();
    if (out.kind === 'visual') {
      scores.dressUp = out.dressUp;
      sess.dressUp = out.outfit;
    } else scores[out.kind] = out.points;
    round = null;
    index++;
    if (index < kinds.length) {
      startRound();
      return;
    }
    if (sess.mode === 'practice') {
      sess.placement = practicePlacement(scores, sess.rank, sess.competition);
      finished = true;
      return close();
    }
    showResults();
  };

  return {
    tick(f): Step {
      if (finished) return;
      if (results) return results.step() ? ((finished = true), close()) : undefined;
      if (!round) return;
      const out = (round as ContestRound).step(f);
      return out ? finishRound(out) : undefined;
    },
    input(i): Step {
      if (round) return;
      if (dialog.active) return dialog.input(i);
      return;
    },
    view(): ContestView {
      const sess = s();
      const practice = sess.mode === 'practice';
      const heading = {
        rank: t.message(practice ? 'Contest_Text_Practice' : RANK_NAMES[sess.rank]!),
        type: t.message(sess.competition === CONTEST_COMPETITION.practiceDance ? 'Contest_Text_Contest' : TYPE_NAMES[sess.type]!),
      };
      return { app: 'contest', heading, round: round ? (round as ContestRound).view() : null, results: results?.view() ?? null, message: dialog.message(), yesNo: null };
    },
  };
}
