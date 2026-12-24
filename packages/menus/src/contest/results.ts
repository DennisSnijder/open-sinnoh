/**
 * A full contest's final results (decomp overlay017 ContestFinalScoring_*: ov17_0224F4D4.c's states, their commands in
 * ov17_02251D6C.c and what they draw in ov17_02250744.c). One step a tick:
 *
 * - the hall: the four Pokémon on the stage and cameras flashing (ov17_0223F774) while the MC says the judging is over;
 * - the score board, once the music has faded out (30 ticks): the MC announces each round, then the four rows' bars grow
 *   a px a tick (ov17_02252858), and the places appear, the last first (ov17_02252580);
 * - the winner: the MC names it, the band opens 4 px a tick (ov17_022515F4), its picture comes in 8 px a tick
 *   (ov17_02251784) under the confetti (ov17_02251070, ov17_02251140), its cry; then the music and the picture fade
 *   away over 90 ticks (ov17_022529C8), to white.
 *
 * Only the messages wait for the player, as on the DS. The scoring draws its four tie-break numbers first; every tick
 * draws one more of the contest's RNG (ContestFinalScoring_Main) and each piece of confetti six.
 */
import { dexOf, type ContestResult, type ContestResultsRow, type ContestResultsView, type ContestSession, type Registries } from '@opensinnoh/contracts';
import { isShiny, monGender, type Id } from '@opensinnoh/core';

/** Sequences by symbol: the BGMs and the SEs the decomp plays. */
const SEQ = { hall: 'SEQ_CON_TEST', board: 'SEQ_CO_KEKKA', winner: 'SEQ_CO_FANFA', open: 'SEQ_SE_DP_CON_007', camera: 'SEQ_SE_DP_KATI', announce: 'SEQ_SE_DP_CON_033', grow: 'SEQ_SE_PL_CON_034', grown: 'SEQ_SE_DP_CON_032', place: 'SEQ_SE_DP_DECIDE' } as const;
const TEXT = {
  judged: 'ContestResults_Text_JudgingCompleted',
  categories: 'ContestResults_Text_AnnounceIndividualCategories',
  rounds: ['ContestResults_Text_VisualCompetitionResults', 'ContestResults_Text_DanceCompetitionResults', 'ContestResults_Text_ActingCompetitionResults'],
  winner: 'ContestResults_Text_TheWinnerIs',
} as const;
/**
 * The texts checked with the menus' strings: every base pack names them. The categories' line is Platinum's alone, read
 * as the MC says it.
 */
export const RESULTS_TEXTS = [TEXT.judged, ...TEXT.rounds, TEXT.winner];
/** Unk_ov17_02254AB4: the ticks before each camera flash, over and over; its brightness (4 of 16) goes in 6 ticks. */
const CAMERAS = [20, 35, 8, 30, 21, 25, 30, 15];
const FLASH = { level: 4, ticks: 6 };
/** StartScreenFade(…, 6, 1), Sound_StopBGM(…, 30), and the end's Sound_StopBGM and white (90, then 60 held). */
const FADE = 6;
const BGM_FADE = 30;
const END = { fade: 90, hold: 61 };
/** The ticks the MC waits: after the introduction, the bars' start, each round's bars, each place, the winner's cry. */
const WAIT = { categories: 61, bars: 46, rounds: [61, 91, 16], place: 32, cry: 61 };
const BAND = { open: 48, step: 4 };
/** The winner's picture: from past the right edge to the middle. */
const WINNER = { from: 256 + 40, to: 128, step: 8 };
/** Eight pieces at once, then one every five ticks while fewer than 48 fall. */
const CONFETTI = { first: 8, every: 5, most: 48, kinds: 9 };

export interface ResultsDeps {
  registries: Registries;
  session: ContestSession;
  result: ContestResult;
  /** The rounds' names and the total's (`ContestResultsView.headings`). */
  headings: string[];
  rng(): number;
  /** Shows a message's pages, waiting for the player at each. */
  say(text: string, ...slots: string[]): void;
  /** Whether a message is up. */
  talking(): boolean;
  bgm(name: string): void;
  fadeOutBgm(ticks: number): void;
  se(name: string): void;
  stopSe(name: string): void;
  cry(species: Id, form: number): void;
  crying(): boolean;
}

interface Piece {
  kind: number;
  x: number;
  y: number;
  drift: number;
  angle: number;
  turn: number;
  sway: number;
}

export interface ContestResults {
  /** One tick; true once the results are over. */
  step(): boolean;
  view(): ContestResultsView;
}

export function contestResults(d: ResultsDeps): ContestResults {
  const { session, result } = d;
  const dex = dexOf(d.registries);
  let tick = 0;
  let scene: ContestResultsView['scene'] = 'hall';
  let fade: ContestResultsView['fade'] = { color: 'black', level: 16 };
  let camera: { wait: number; next: number; flash: number } | null = null;
  let band = 0;
  let winner: ContestResultsView['winner'] = null;
  let confetti: Piece[] | null = null;
  let confettiWait = 0;
  // The rows top to bottom are the entries 1 to 4: contestants 3 to 0.
  const rows = [3, 2, 1, 0].map((id): ContestResultsRow & { id: number } => {
    const { mon, trainerName } = session.entrants[id]!;
    return {
      id,
      entry: 4 - id,
      trainer: trainerName,
      mon: mon.nickname ?? d.registries.species.get(mon.species)!.name,
      species: mon.species,
      form: mon.form,
      shiny: isShiny(mon.otId, mon.pid),
      female: monGender(dex, mon) === 'female',
      player: id === 0,
      bars: [],
      points: result.points.map(() => null),
      total: null,
      place: null,
    };
  });
  const rowOf = (place: number) => rows.findIndex((r) => result.placements[r.id] === place);

  const script: (() => boolean)[] = [];
  const run = (f: () => void) => script.push(() => (f(), true));
  const wait = (n: number) => {
    let k = 0;
    script.push(() => ++k >= n);
  };
  const talk = (text: string, ...slots: string[]) => {
    run(() => d.say(text, ...slots));
    script.push(() => !d.talking());
  };
  const fadeTo = (color: 'black' | 'white', from: number, to: number, ticks: number) => {
    let k = 0;
    script.push(() => {
      const level = from + ((to - from) * ++k) / ticks;
      fade = level > 0 ? { color, level } : null;
      return k >= ticks;
    });
  };

  // The hall (ContestFinalScoring_Init, the announcement, ov17_022523AC's way to the board).
  d.bgm(SEQ.hall);
  d.se(SEQ.open);
  fadeTo('black', 16, 0, FADE);
  run(() => (camera = { wait: 0, next: 0, flash: FLASH.ticks }));
  talk(TEXT.judged);
  script.push(() => {
    // No new flash starts, the last one goes.
    if (camera && camera.flash < FLASH.ticks) return false;
    camera = null;
    d.fadeOutBgm(BGM_FADE);
    return true;
  });
  fadeTo('black', 0, 16, FADE);
  run(() => (scene = 'board'));
  wait(BGM_FADE - FADE);
  fadeTo('black', 16, 0, FADE);
  run(() => d.bgm(SEQ.board));
  talk(TEXT.categories);
  wait(WAIT.categories);
  // ov17_02250178, ov17_02250284, ov17_022503B0: the rounds.
  TEXT.rounds.forEach((text, round) => {
    const bars = result.bars[round]!;
    const any = bars.some((b) => b > 0);
    talk(text);
    run(() => d.se(SEQ.announce));
    wait(WAIT.bars);
    run(() => {
      for (const r of rows) r.bars.push({ length: 0, full: bars[r.id]! });
      if (any) d.se(SEQ.grow);
    });
    script.push(() => {
      let growing = false;
      for (const r of rows) {
        const bar = r.bars[round]!;
        if (bar.length >= bar.full) continue;
        bar.length++;
        growing = true;
      }
      return !growing;
    });
    run(() => {
      if (any) d.se(SEQ.grown);
      d.stopSe(SEQ.grow);
      for (const r of rows) r.points[round] = result.points[round]![r.id]!;
    });
    wait(WAIT.rounds[round]!);
  });
  // ov17_02252580: the places, the last first.
  for (const place of [3, 2, 1, 0]) {
    run(() => {
      const r = rows[rowOf(place)]!;
      r.place = place;
      r.total = result.totals[r.id]!;
      d.se(SEQ.place);
    });
    wait(WAIT.place);
  }
  // ov17_0225266C: the winner.
  const first = rows[rowOf(0)]!;
  talk(TEXT.winner, String(first.entry), first.trainer, first.mon);
  run(() => {
    confetti = [];
    for (let i = 0; i < CONFETTI.first; i++) confetti.push(piece());
    d.bgm(SEQ.winner);
    d.se(SEQ.open);
  });
  script.push(() => (band += BAND.step) >= BAND.open);
  run(() => (winner = { row: rows.indexOf(first), x: WINNER.from }));
  script.push(() => (winner!.x -= WINNER.step) <= WINNER.to);
  run(() => d.cry(first.species, first.form));
  script.push(() => !d.crying());
  wait(WAIT.cry);
  run(() => d.fadeOutBgm(END.fade));
  fadeTo('white', 0, 16, END.fade);
  run(() => (confetti = null));
  wait(END.hold);

  /** ov17_02251070: a piece above the top, its drift to the left, sway and turn (1/256 px and degrees a tick). */
  function piece(): Piece {
    const x = (d.rng() & 0xff) + 20;
    const y = -16 + (d.rng() % 48);
    const drift = (d.rng() % 0x200) + 0x60;
    const turn = (d.rng() % 0x300) + 0x100;
    const sway = (d.rng() % 24) + 16;
    return { kind: d.rng() % CONFETTI.kinds, x: x * 256, y: y * 256, drift, angle: 0, turn, sway };
  }
  const swayed = (p: Piece) => Math.trunc(Math.sin((Math.trunc(p.angle / 256) * Math.PI) / 180) * p.sway);
  /** ov17_0225102C, ov17_02251140. */
  const fall = () => {
    if (!confetti) return;
    if (confetti.length < CONFETTI.most && ++confettiWait >= CONFETTI.every) {
      confettiWait = 0;
      confetti.push(piece());
    }
    for (const p of confetti) {
      p.angle = (p.angle + p.turn) % (360 * 256);
      p.x -= p.drift;
      p.y += 0x280;
    }
    confetti = confetti.filter((p) => p.y <= (192 + 16) * 256 && p.x >= -16 * 256);
  };
  /** ov17_0223F774. */
  const cameras = () => {
    if (!camera) return;
    if (camera.flash < FLASH.ticks) camera.flash++;
    else if (++camera.wait > CAMERAS[camera.next]!) {
      camera.wait = 0;
      camera.next = (camera.next + 1) % CAMERAS.length;
      camera.flash = 0;
      d.se(SEQ.camera);
    }
  };

  return {
    step() {
      tick++;
      d.rng();
      cameras();
      fall();
      if (script[0]!()) script.shift();
      return script.length === 0;
    },
    view: () => ({
      scene,
      tick,
      fade: fade && { ...fade },
      flash: camera ? Math.ceil((FLASH.level * (FLASH.ticks - camera.flash)) / FLASH.ticks) : 0,
      headings: d.headings,
      rows: rows.map(({ id: _, ...r }) => ({ ...r, bars: r.bars.map((b) => ({ ...b })), points: [...r.points] })),
      band,
      winner: winner && { ...winner },
      confetti: (confetti ?? []).map((p) => ({ kind: p.kind, x: Math.trunc(p.x / 256) + swayed(p), y: Math.trunc(p.y / 256) })),
    }),
  };
}
