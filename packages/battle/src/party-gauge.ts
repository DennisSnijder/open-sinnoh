/**
 * The row of Poké Balls for a side's party (decomp party_gauge.c): an arrow and six balls slide in from the side's edge
 * and out again. At a trainer battle's start the balls roll in one after the other, past their places, and all roll back
 * into them; at a switch they come in with the arrow. Headless, a tick a game frame (30 Hz).
 */
import type { PartyGaugeView } from '@opensinnoh/contracts';

/** What a slot of the party holds (enum PartyStockStatus). */
export type PartyGaugeSlot = 'none' | 'alive' | 'fainted' | 'status';

export interface PartyGaugeInput {
  side: 'player' | 'enemy';
  /** `start`: a trainer battle's opening. `switch`: a Pokémon being replaced. */
  type: 'start' | 'switch';
  /** The side's six slots, in its battle order; eggs are left out, so the empty ones come last. */
  slots: readonly PartyGaugeSlot[];
  /** `type: 'switch'` for the enemy's first battler in doubles: the row stands above the other healthbox. */
  high?: boolean;
  /** Plays a sound by Platinum's sequence number. */
  sound?: (seq: number) => void;
}

/** SEQ_SE_DP_TB_START, _KON and _KARA. */
const SE = { arrow: 1809, ball: 1810, empty: 1811 };
const SLOTS = 6;
/** The party_gauge sheet's animations, by side: the balls' roll one way for each. */
const BALLS = {
  enemy: { alive: 0, status: 1, fainted: 2, none: 6 },
  player: { alive: 3, status: 4, fainted: 5, none: 6 },
};
const ARROW = { enemy: 7, player: 8 };
/**
 * DS px. `dir`: the way in. Slot 0's ball stops at `ball`, each next one 16 px behind it; rolling in they stop 6 px on, 15
 * px apart.
 */
const LAYOUT = {
  player: { dir: -1, arrowFrom: 352, arrow: 224, ballFrom: 276, ball: 162, y: 120 },
  enemy: { dir: 1, arrowFrom: -96, arrow: 32, ballFrom: -20, ball: 94, y: 56 },
};
const HIGH = 36;
const BALL_ABOVE_ARROW = 6;
const SPEED = { in: 18, back: 6, arrowOut: 4, ballOut: 12 };
/** Ticks before the arrow and the balls of the opening's row leave, and between its balls, in and out. */
const HIDE_DELAY = 4;
const FIRST_BALL = 5;
const BALL_DELAY = 3;
/** Past the screen's edge by this much a ball leaving is gone. */
const OUTSIDE = 16;

interface Ball {
  slot: number;
  x: number;
  anim: number;
  /** Ticks into the animation. */
  tick: number;
  phase: 'in' | 'wait' | 'back' | 'settle' | 'still' | 'out' | 'gone';
  delay: number;
  counted: boolean;
}

const other = (side: PartyGaugeInput['side']) => (side === 'player' ? 'enemy' : 'player');

export class PartyGauge {
  private readonly at: (typeof LAYOUT)['player'];
  private readonly y: number;
  private arrow: { x: number; phase: 'in' | 'settle' | 'still' | 'out' | 'gone'; delay: number };
  private readonly balls: Ball[];
  /** Balls that have come in; the opening's all roll back together. */
  private arrived = 0;
  /** 16 (opaque) to 0. */
  private alpha = 16;

  constructor(private readonly input: PartyGaugeInput) {
    if (input.slots.length !== SLOTS) throw new Error(`party gauge: ${input.slots.length} slots`);
    this.at = LAYOUT[input.side];
    this.y = this.at.y - (input.high ? HIGH : 0);
    this.arrow = { x: this.at.arrowFrom, phase: 'in', delay: 0 };
    this.balls = input.slots.map((s, slot) => ({
      slot,
      x: this.at.ballFrom,
      anim: BALLS[input.side][s],
      tick: input.type === 'start' ? 1 : 0,
      phase: 'in',
      delay: input.type === 'start' ? FIRST_BALL + BALL_DELAY * slot : 0,
      counted: false,
    }));
    input.sound?.(SE.arrow);
  }

  /** Still coming in or going out: the battle's next step waits for it (PartyGauge_ShowIsDone, _HideIsDone). */
  get busy(): boolean {
    const rest = (p: string) => p === 'still' || p === 'gone';
    return !rest(this.arrow.phase) || !this.balls.every((b) => rest(b.phase));
  }

  /** Gone for good, after `hide`. */
  get gone(): boolean {
    return this.arrow.phase === 'gone' && this.balls.every((b) => b.phase === 'gone');
  }

  /** Starts its way out: the opening's row runs on across the screen as it fades, a switch's fades where it is. */
  hide(): void {
    if (this.busy) throw new Error('party gauge: hidden while it moves');
    const start = this.input.type === 'start';
    this.arrow.phase = 'out';
    this.arrow.delay = start ? HIDE_DELAY : 0;
    for (const b of this.balls) {
      b.phase = 'out';
      b.delay = start ? HIDE_DELAY + BALL_DELAY * b.slot : 0;
    }
  }

  tick(): void {
    this.tickArrow();
    for (const b of this.balls) this.tickBall(b);
  }

  private tickArrow(): void {
    const { arrow, at } = this;
    if (arrow.phase === 'in') {
      arrow.x += at.dir * SPEED.in;
      if ((arrow.x - at.arrow) * at.dir >= 0) {
        arrow.x = at.arrow;
        arrow.phase = 'settle';
      }
    } else if (arrow.phase === 'settle') arrow.phase = this.alpha ? 'still' : 'gone';
    else if (arrow.phase === 'out') {
      if (arrow.delay > 0) {
        arrow.delay--;
        return;
      }
      if (this.input.type === 'start') arrow.x += at.dir * SPEED.arrowOut;
      if (--this.alpha === 0) arrow.phase = 'settle';
    }
  }

  private tickBall(b: Ball): void {
    const { at } = this;
    const start = this.input.type === 'start';
    const place = at.ball - at.dir * b.slot * 16;
    switch (b.phase) {
      case 'in': {
        if (b.delay > 0) {
          b.delay--;
          return;
        }
        const to = start ? at.ball - at.dir * (b.slot * 15 - 6) : place;
        b.x += at.dir * SPEED.in;
        if (start) b.tick++;
        if ((b.x - to) * at.dir < 0) return;
        b.x = to;
        b.phase = start ? 'wait' : 'settle';
        if (start && this.input.side === 'player') this.input.sound?.(this.input.slots[b.slot] === 'none' ? SE.empty : SE.ball);
        return;
      }
      case 'wait':
        if (!b.counted) this.arrived++;
        b.counted = true;
        if (this.arrived < SLOTS) {
          b.tick++;
          return;
        }
        b.anim = BALLS[other(this.input.side)][this.input.slots[b.slot]!];
        b.tick = 0;
        b.phase = 'back';
        return this.tickBall(b);
      case 'back':
        b.x -= at.dir * SPEED.back;
        b.tick++;
        if ((b.x - place) * at.dir > 0) return;
        b.x = place;
        b.phase = 'settle';
        return;
      case 'settle':
        b.tick = 0;
        b.phase = 'still';
        return;
      case 'out':
        if (this.alpha === 0) b.phase = 'gone';
        else if (!start) return;
        else if (b.delay > 0) b.delay--;
        else {
          b.x += at.dir * SPEED.ballOut;
          b.tick++;
          if (b.x < -OUTSIDE || b.x > 256 + OUTSIDE) b.phase = 'gone';
        }
    }
  }

  get view(): PartyGaugeView {
    const { side } = this.input;
    return {
      side,
      sprites: [
        { anim: ARROW[side], tick: 0, x: this.arrow.x, y: this.y },
        ...this.balls.filter((b) => b.phase !== 'gone').map((b) => ({ anim: b.anim, tick: b.tick, x: b.x, y: this.y - BALL_ABOVE_ARROW })),
      ],
      alpha: this.alpha / 16,
    };
  }
}
