/**
 * The trainer card (decomp applications/trainer_case: front and back, the badge case) and its signing mode
 * (decomp applications/signature.c: the Pokémon Center 2F attendant's `start_signature_app`, drawn on the
 * card's back here; from the card itself, `sign` on the back opens it too). The Pokédex is pokedex.ts.
 */
import type { Button, Id } from '@opensinnoh/core';
import { encodeSignature, engineSequence, newGameRecord, type AppField, type TrainerCardView } from '@opensinnoh/contracts';
import { addToGameRecord, cardStars, dexCounts, dexList, incrementTrainerScore, polishBadge, polishLevel, polishOf, SignaturePad, type PenPoint } from '@opensinnoh/services';
import { hgssLook, menuDialog, menuSe, playTime, type MenuContext } from './context.ts';
import type { Screen, Step } from './stack.ts';

type Input = { button: Button } | { tap: string };

/** The badge order (decomp BADGE_ID_*): the card's case shows badge i in slot i. */
const BADGES = ['COAL', 'FOREST', 'COBBLE', 'FEN', 'RELIC', 'MINE', 'ICICLE', 'BEACON'];
/** The case's badges got: the base's (`NewGame.badges`, HeartGold's sixteen), else Platinum's eight (BADGE_ID_*). */
function badgesGot(ctx: MenuContext): boolean[] {
  const got = ctx.state.badges;
  const own = newGameRecord(ctx.registries).badges;
  return own ? own.map((b) => got.includes(b)) : BADGES.map((b) => got.some((id) => id.endsWith(`:BADGE_ID_${b}`)));
}

/**
 * Where the Japanese game ends a value beside the units painted on its card, or starts the colon and a missing date's dashes: DS px in
 * the row, measured in that ROM's trainer case code (overlay 71). A date is year, month, day.
 */
const PAINTED = { money: 120, dex: 112, hours: 200, colon: 202, minutes: 224, date: [168, 192, 216], noDate: [0x98, 0xb0, 0xc8], linked: 208, wins: 160, losses: 224 } as const;

/** Polishing and chiming the case's badges with the stylus (decomp trainer_case main.c, badge_chimes.c). */
class BadgeCloth {
  /** Strokes towards each badge's next point of polish. */
  private readonly strokes = BADGES.map(() => 0);
  /** The effect players and the badge each chimed last, the latest first. */
  private readonly chimes = Array.from({ length: CHIME.players }, (_, player) => ({ player, badge: -1 }));
  private last: PenPoint | null = null;
  private direction = { x: 0, y: 0 };
  private sound = 0;

  constructor(private readonly ctx: MenuContext) {}

  private got(i: number): Id | undefined {
    return this.ctx.state.badges.find((id) => id.endsWith(`:BADGE_ID_${BADGES[i]}`));
  }

  levels(): number[] {
    return BADGES.map((_, i) => {
      const badge = this.got(i);
      return badge ? polishLevel(polishOf(this.ctx.state, badge)) : 0;
    });
  }

  chime(i: number): void {
    const badge = this.got(i);
    const seq = engineSequence(this.ctx.registries, CHIME.seq);
    if (!badge) return;
    if (!seq) return menuSe(this.ctx, CHIME.seq);
    // A badge keeps its player, so four can ring together; a fifth takes the one that rang longest ago.
    const at = this.chimes.findIndex((c) => c.badge === i);
    const [c] = this.chimes.splice(at < 0 ? this.chimes.length - 1 : at, 1);
    this.chimes.unshift({ player: c!.player, badge: i });
    this.ctx.host.sound?.playSe(seq, 0, { player: c!.player, pitch: CHIME.pitches[i]! - CHIME.perLevel * (4 - polishLevel(polishOf(this.ctx.state, badge))) });
  }

  rub(p: PenPoint): void {
    const from = this.last;
    this.last = p;
    const col = BADGE_AT.x.findIndex((x) => p.x >= x && p.x < x + BADGE_AT.size);
    const row = BADGE_AT.y.findIndex((y) => p.y >= y && p.y < y + BADGE_AT.size);
    const i = row * BADGE_AT.x.length + col;
    const badge = col < 0 || row < 0 ? undefined : this.got(i);
    if (!from || !badge) return;
    const [dx, dy] = [p.x - from.x, p.y - from.y];
    const far = Math.max(Math.abs(dx), Math.abs(dy));
    if (far < STROKE.min || far > STROKE.max) return;
    const turned = this.direction.x * dx < 0 || this.direction.y * dy < 0;
    if (turned) this.sound = 1 - this.sound;
    if (turned || (!this.direction.x && !this.direction.y)) menuSe(this.ctx, RUB_SE[this.sound]!);
    this.direction = { x: dx, y: dy };
    this.strokes[i] = polishBadge(this.ctx.state, badge, this.strokes[i]! + 1);
  }

  lift(): void {
    this.last = null;
    this.direction = { x: 0, y: 0 };
    this.sound = 0;
  }
}

/** Decomp RECORD_TIMES_SIGNED_TRAINER_CARD. */
const RECORD_TIMES_SIGNED = 114;

/** The case's badges (decomp main.c's touch rectangles), four in a row: their corners and sizes in its DS px. */
const BADGE_AT = { x: [24, 80, 136, 192], y: [40, 96], size: 40 };
/** SEQ_SE_DP_MIGAKU01, 02 (rubbing) and SEQ_SE_DP_BADGE_C, the chime: each badge's own pitch, lower by 152 a level under the brightest. */
const RUB_SE = [1682, 1683];
const CHIME = { seq: 1684, players: 4, pitches: [0, 128, 256, 320, 448, 576, 704, 768], perLevel: 152 };
/** A stroke is 3 to 40 px along one axis between two samples, and at most 40 along the other. */
const STROKE = { min: 3, max: 40 };

/** `pen:<x>,<y>[;<x>,<y>…]` (or `rub:`) → the samples (window pixels); throws on anything else. */
function penPoints(tap: string): PenPoint[] {
  return tap
    .slice(4)
    .split(';')
    .map((p) => {
      const m = /^(-?\d+),(-?\d+)$/.exec(p);
      if (!m) throw new Error(`trainer card: bad pen sample "${p}" in ${tap}`);
      return { x: Number(m[1]), y: Number(m[2]) };
    });
}

/**
 * `mode` 'card': the start menu's card (A flips, B leaves, left and right turn the case to an expansion's page; `sign` on the back starts signing, B cancels it).
 * 'signature': the signature app (decomp SignatureApp): signing on the back at once, no cancel; DONE and
 * YES close the app.
 */
export function trainerCardScreen(ctx: MenuContext, mode: 'card' | 'signature' = 'card'): Screen {
  const t = ctx.text;
  if (mode === 'card') menuSe(ctx, 1685);
  let side: 'front' | 'back' = mode === 'signature' ? 'back' : 'front';
  let pad: SignaturePad | null = mode === 'signature' ? new SignaturePad() : null;
  // An expansion's page of the case, once one of its badges is got; the case opens on the base game's.
  const extra = mode === 'card' && [...ctx.registries.badgeCases.values()].find((c) => c.badges.some((b) => ctx.state.badges.includes(b.badge)));
  let extraOpen = false;
  // HeartGold's sixteen have no polish.
  const cloth = mode === 'card' && !newGameRecord(ctx.registries).badges ? new BadgeCloth(ctx) : null;
  const dialog = menuDialog(ctx);
  const field = (label: string, value: string, places?: AppField['places']): AppField => (places && t.cardUnitsPainted ? { label, value: places.map((p) => p.text).join(' '), places } : { label, value });
  const dateField = (label: string, date: string | null): AppField => {
    if (!date) return field(label, t.t('cardBlankDate'), PAINTED.noDate.map((x) => ({ text: t.t('cardNoDate'), x })));
    const [y, m, d] = date.split('-').map(Number);
    const two = (n: number) => String(n).padStart(2, '0');
    return field(label, t.t('cardDate', '', '', two(y! % 100), t.month(m! - 1), String(d)), [two(y! % 100), two(m!), two(d!)].map((text, i) => ({ text, end: PAINTED.date[i]! })));
  };
  // Decomp SignatureApp_ConfirmDone YES: the score counts every signing (TRAINER_SCORE_EVENT_SIGNED_TRAINER_CARD), and the app saves the window.
  const save = (p: SignaturePad): Step => {
    ctx.state.signature = encodeSignature(p.pixels);
    incrementTrainerScore(ctx.state, ctx.registries, 'SIGNED_TRAINER_CARD');
    addToGameRecord(ctx.state, ctx.registries, RECORD_TIMES_SIGNED, 1);
    pad = null;
    return mode === 'signature' ? { close: { app: 'signature' } } : undefined;
  };
  // DONE: "Is this OK?" YES saves; NO asks "Redo your autograph?" (YES clears the window, NO goes on drawing).
  const done = (p: SignaturePad): Step =>
    dialog.confirm(t.print('signOk'), (yes) =>
      yes
        ? save(p)
        : dialog.confirm(t.print('signRedo'), (redo) => {
            if (redo) p.clear();
            return;
          }),
    );
  const flip = () => { menuSe(ctx, 1686); side = side === 'front' ? 'back' : 'front'; };
  const turnCase = () => { if (extra) { menuSe(ctx, 1686); extraOpen = !extraOpen; } };
  const close = (): Step => { menuSe(ctx, 1689); return 'pop'; };
  const signInput = (p: SignaturePad, i: Input): Step => {
    if ('tap' in i && i.tap === 'pen-up') {
      p.up();
      return;
    }
    if (dialog.active) return dialog.input(i);
    if ('tap' in i) {
      if (i.tap.startsWith('pen:')) p.pen(penPoints(i.tap));
      else if (i.tap === 'clear') p.clear();
      else if (i.tap === 'done') return done(p);
      else if (i.tap === 'back' && mode === 'card') pad = null;
      return;
    }
    if (i.button === 'b' && mode === 'card') pad = null;
    return;
  };
  return {
    view(): TrainerCardView {
      const s = ctx.state;
      const counts = dexCounts(s, dexList(ctx.registries, s.pokedex.national));
      const count = (label: string, n: number, end: number, format: 'cardNumber' | 'cardTimes' = 'cardNumber') => field(label, t.slot(format, 5, String(n)), [{ text: String(n), end }]);
      const { hours, minutes } = s.playTime;
      return {
        app: 'trainer-card',
        title: t.t('startTrainer', s.names.player),
        side,
        fields: [
          // Decomp TrainerInfo_ID_LowHalf: the card shows the low 16 bits, five digits.
          { label: t.t('cardIdNo'), value: String(s.trainerId & 0xffff).padStart(5, '0') },
          { label: t.t('cardName'), value: s.names.player },
          field(t.t('cardMoney'), t.slot('cardMoneyFormat', 5, String(s.money)), [{ text: String(s.money), end: PAINTED.money }]),
          // Decomp TrainerCard_DrawFrontText: the Pokédex row stays blank until the Pokédex is obtained.
          s.pokedex.obtained ? count(t.t('cardPokedex'), counts.seen, PAINTED.dex) : { label: '', value: '' },
          // A bare number (TrainerCard_DrawNumber): no word for a count after it.
          { label: t.t('cardScore'), value: String(s.records.score) },
          field(t.t('cardTime'), playTime(ctx), [{ text: String(hours), end: PAINTED.hours }, { text: ':', x: PAINTED.colon }, { text: String(minutes).padStart(2, '0'), end: PAINTED.minutes }]),
        ],
        started: dateField(t.t('cardStarted'), s.startDate),
        back: [
          dateField(t.t('cardHallOfFame'), s.records.hallOfFame),
          count(t.t('cardTimesLinked'), s.records.timesLinked, PAINTED.linked, 'cardTimes'),
          field(t.t('cardLinkBattles'), `${t.t('cardW')}${s.records.linkBattleWins} ${t.t('cardL')}${s.records.linkBattleLosses}`, [
            { text: String(s.records.linkBattleWins), end: PAINTED.wins },
            { text: String(s.records.linkBattleLosses), end: PAINTED.losses },
          ]),
          count(t.t('cardLinkTrades'), s.records.linkTrades, PAINTED.linked, 'cardTimes'),
        ],
        gender: s.gender,
        ...hgssLook(ctx),
        badges: badgesGot(ctx),
        ...(cloth ? { polish: cloth.levels() } : {}),
        ...(extra ? { extra: { title: extra.title, open: extraOpen, badges: extra.badges.map((b) => ({ name: b.name, got: s.badges.includes(b.badge) })), ...(extra.art ? { art: extra.art } : {}) } } : {}),
        stars: cardStars(s, ctx.registries),
        pokedex: s.pokedex.obtained,
        signature: pad ? encodeSignature(pad.pixels) : s.signature,
        signing: pad ? { prompt: t.t('signPrompt'), done: t.t('signDone'), message: dialog.message(), yesNo: dialog.yesNo(), cancel: mode === 'card' } : null,
        done: t.t('bagCancel'),
      };
    },
    dialog,
    input(i: Input): Step {
      if (pad) return signInput(pad, i);
      if ('tap' in i) {
        if (i.tap === 'flip') flip();
        else if (i.tap === 'case') turnCase();
        else if (i.tap === 'sign' && side === 'back') pad = new SignaturePad();
        else if (cloth && !extraOpen && i.tap.startsWith('badge:')) cloth.chime(Number(i.tap.slice(6)));
        else if (cloth && !extraOpen && i.tap.startsWith('rub:')) penPoints(i.tap).forEach((p) => cloth.rub(p));
        else if (i.tap === 'rub-end') cloth?.lift();
        else if (i.tap === 'done' || i.tap === 'back') return close();
        return;
      }
      if (i.button === 'a') flip();
      else if (i.button === 'b') return close();
      else if (i.button === 'left' || i.button === 'right') turnCase();
      return;
    },
  };
}
