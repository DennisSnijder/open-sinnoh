/**
 * The Battle Frontier's Scratch-Off Cards (decomp applications/scratch_off_cards/main.c), headless: the cards' deals,
 * the scratching and the prizes, stepped one 30 Hz frame at a time. The app (packages/menus) feeds it the frame's input
 * and plays its sounds; the screen draws its view.
 * - The draws come from the session's own LCRNG (`seed`: one draw of the game's main stream at launch; the DS draws from
 *   its global LCRNG), in the DS's order: per card the two Dittos, the other seven cells (with the DS's 30-try fallback,
 *   which also runs, and draws, for the two loop turns left over), the Nugget's place and the three distinct berries.
 * - A card holds two Dittos, three of one prize's Pokémon and two each of the next two (in board order, wrapping). The
 *   first three cells the stylus touches are the card's to scratch; a cell is revealed when 380 of its 25×20 window's
 *   pixels are scratched (each stylus sample scratches a 6×6 square). Three revealed cells of one Pokémon, with Ditto
 *   standing in for any, win that prize: a Nugget, or three of a berry.
 * - Stylus samples (our input model): a frame's stylus point, with points every 2 px back to the last frame's while the stylus
 *   stays down (the DS samples the touch pad several times a frame). The keys (our addition) scratch the cell under the
 *   cursor along a sweep while A is held.
 */
import { Lcrng, type Button, type Id } from '@opensinnoh/core';
import { SCRATCH_OFF, type ScratchOffTables, type ScratchOffView } from '@opensinnoh/contracts';

/** The scratch region (SCRATCH_REGION_WIDTH × _HEIGHT) and the reveal threshold (CheckIfCellIsRevealed). */
const REGION = { width: 240, height: 160 };
const REVEAL = { width: 25, height: 20, pixels: 380 };
/** A cell value not yet placed (ClearScratchCellValues). */
const EMPTY = 176;

/** sScratchCellHitboxes (= sScratchCellScreenPixelRegions): each cell's touch box on the bottom screen. */
export const SCRATCH_CELL_BOXES = [
  { top: 21, bottom: 54, left: 32, right: 89 },
  { top: 21, bottom: 54, left: 102, right: 157 },
  { top: 21, bottom: 54, left: 170, right: 227 },
  { top: 68, bottom: 100, left: 32, right: 89 },
  { top: 68, bottom: 100, left: 102, right: 157 },
  { top: 68, bottom: 100, left: 170, right: 227 },
  { top: 114, bottom: 148, left: 32, right: 89 },
  { top: 114, bottom: 148, left: 102, right: 157 },
  { top: 114, bottom: 148, left: 170, right: 227 },
] as const;
/** sScratchCellPixelRegions: the top left of each cell's 25×20 reveal window. */
const REVEAL_AT = [
  [42, 27], [117, 27], [189, 27],
  [42, 74], [117, 74], [189, 74],
  [42, 120], [117, 120], [189, 120],
] as const;
/** sSelectableCardHitBoxes: the four cards' touch boxes while picking (the screen's `card:<n>` targets). */
export const SCRATCH_CARD_BOXES = [
  { top: 42, bottom: 154, left: 0, right: 80 },
  { top: 42, bottom: 154, left: 88, right: 138 },
  { top: 42, bottom: 154, left: 144, right: 195 },
  { top: 42, bottom: 154, left: 204, right: 254 },
] as const;

/** Frames of each timed phase (the slides at the DS's speeds: 32 px a frame for the deal, 16 for the card). */
export const SCRATCH_FRAMES = { fade: 12, deal: 32, pull: 24, cardIn: 16, start: 30, dittoWait: 30, mosaic: 10, banner: 60, lose: 90, cardOut: 16, fadeOutDelay: 10 } as const;
/** Sound effects by SDAT index. */
export const SCRATCH_SE = { slide: 1359, button: 1508, scratch: 1358, reveal: 1506, win: 1360, lose: 1523, start: 1361, ditto: 1362 } as const;

export interface ScratchCard {
  /** Per cell: 0–3 the prize in `items` order, 4 Ditto. */
  cells: number[];
  /** The four prizes in board order (the Nugget once). */
  items: Id[];
}

/**
 * State_SetupScratchCard's deal (PlaceDittosInCells, PlaceRemainingValuesInCells, SelectItemsWinnableOnCard): the draws
 * in the DS's order.
 */
export function dealScratchCard(rng: Lcrng, tables: ScratchOffTables): ScratchCard {
  const cells = Array<number>(SCRATCH_OFF.cells).fill(EMPTY);
  for (let i = 0; i < 2; i++) {
    for (;;) {
      const at = rng.next() % SCRATCH_OFF.cells;
      if (cells[at] === EMPTY) {
        cells[at] = SCRATCH_OFF.ditto;
        break;
      }
    }
  }
  let value = rng.next() % SCRATCH_OFF.items;
  const advance = (i: number) => {
    if (i === 2 || i === 4 || i === 6) value = (value + 1) % SCRATCH_OFF.items;
  };
  for (let i = 0; i < SCRATCH_OFF.cells; i++) {
    let tries = 0;
    for (;;) {
      const at = rng.next() % SCRATCH_OFF.cells;
      if (cells[at] === EMPTY) {
        cells[at] = value;
        advance(i);
        break;
      }
      if (++tries >= 30) {
        const free = cells.indexOf(EMPTY);
        if (free >= 0) {
          cells[free] = value;
          advance(i);
        }
        break;
      }
    }
  }
  if (tables.berries.length < SCRATCH_OFF.items - 1) throw new Error(`scratch-off: ${tables.berries.length} berries, a card needs ${SCRATCH_OFF.items - 1}`);
  const nugget = rng.next() % SCRATCH_OFF.items;
  const picked: number[] = [];
  const items = Array.from({ length: SCRATCH_OFF.items }, (_, i): Id => {
    if (i === nugget) return tables.nugget;
    for (;;) {
      const k = rng.next() % tables.berries.length;
      if (!picked.includes(k)) {
        picked.push(k);
        return tables.berries[k]!;
      }
    }
  });
  return { cells, items };
}

/**
 * CheckIfThreeOfAKindFound on the first three revealed cells: the matched value (Ditto stands in for any), or null.
 * Two Dittos win with the third cell's value.
 */
export function scratchWin(values: readonly number[]): number | null {
  if (values.length < SCRATCH_OFF.toScratch) return null;
  const [a, b, c] = values as [number, number, number];
  const d = SCRATCH_OFF.ditto;
  const three =
    (a === b && a === c) || (a === d && b === d) || (a === d && c === d) || (b === d && c === d) || (a === d && b === c) || (b === d && a === c) || (c === d && a === b);
  if (!three) return null;
  // The first non-Ditto of the three; three Dittos never happen (a card has two).
  return values.slice(0, 3).find((v) => v !== d) ?? null;
}

/** The prize for a matched value: the Nugget is 1, a berry 3 (State_ScratchCard). */
export function scratchPrize(card: ScratchCard, value: number, tables: ScratchOffTables): { item: Id; count: number } {
  const item = card.items[value]!;
  return { item, count: item === tables.nugget ? 1 : 3 };
}

/** The keys' sweep over a cell (our addition): samples 4 px apart along rows 5 px apart, inside its touch box. */
function sweep(cell: number): { x: number; y: number }[] {
  const b = SCRATCH_CELL_BOXES[cell]!;
  const out: { x: number; y: number }[] = [];
  let row = 0;
  for (let y = b.top + 3; y <= b.bottom - 2; y += 5, row++) {
    const xs: number[] = [];
    for (let x = b.left + 3; x <= b.right - 2; x += 4) xs.push(x);
    for (const x of row % 2 ? xs.reverse() : xs) out.push({ x, y });
  }
  return out;
}
const SWEEP_PER_FRAME = 2;

type Phase = ScratchOffView['phase'];
export type ScratchEvent = { se: keyof typeof SCRATCH_SE } | { stop: keyof typeof SCRATCH_SE };

export interface ScratchInput {
  pressed: readonly Button[];
  held: readonly Button[];
  /** The stylus on the bottom screen (DS px), null while it is up. */
  stylus: { x: number; y: number } | null;
  /** A tap on a target: `card:<n>`, `skip`, `yes`, `no`. */
  tap?: string;
}

export class ScratchOffGame {
  phase: Phase = 'fade-in';
  t = 0;
  tick = 0;
  /** The card being picked or played. */
  card = 0;
  readonly picks: number[] = [];
  cursor = 0;
  deal: ScratchCard = { cells: [], items: [] };
  /** cellIsScratched: the (at most three) cells the stylus may scratch. */
  readonly allowed = new Set<number>();
  /** scratchedOffCellIdxs: the cells revealed, in order. */
  revealed: number[] = [];
  pair = false;
  erased: number[] = [];
  win: { value: number; mons: number[] } | null = null;
  confirm: { yes: boolean } | null = null;
  readonly won: { item: Id | null; count: number }[] = Array.from({ length: SCRATCH_OFF.cards }, () => ({ item: null, count: 0 }));
  events: ScratchEvent[] = [];
  done = false;
  private readonly rng: Lcrng;
  private marks = new Uint8Array(REGION.width * REGION.height);
  private last: { x: number; y: number } | null = null;
  private sweepAt = 0;
  private scratching = false;
  /** The win has a Ditto to transform (CheckIfDittoTransformNeeded). */
  private ditto = false;

  constructor(
    private readonly tables: ScratchOffTables,
    seed: number,
  ) {
    this.rng = new Lcrng(seed);
  }

  private go(phase: Phase): void {
    this.phase = phase;
    this.t = 0;
  }

  private se(name: keyof typeof SCRATCH_SE): void {
    this.events.push({ se: name });
  }

  step(input: ScratchInput): void {
    this.events = [];
    this.tick++;
    this.t++;
    const pressed = (b: Button) => input.pressed.includes(b);
    switch (this.phase) {
      case 'fade-in':
        if (this.t >= SCRATCH_FRAMES.fade) this.toDeal();
        return;
      case 'deal':
        if (this.t % 8 === 0 && this.t < SCRATCH_FRAMES.deal) this.se('slide');
        if (this.t >= SCRATCH_FRAMES.deal) this.go('pick');
        return;
      case 'pick': {
        let pick: number | null = null;
        const tapped = input.tap ? /^card:([0-3])$/.exec(input.tap) : null;
        if (tapped) pick = Number(tapped[1]);
        else if (pressed('left') || pressed('right')) this.cursor = (this.cursor + (pressed('left') ? 3 : 1)) % SCRATCH_OFF.choices;
        else if (pressed('a')) pick = this.cursor;
        if (pick === null) return;
        this.se('button');
        this.picks.push(pick);
        this.cursor = pick;
        this.go('pull');
        return;
      }
      case 'pull':
        if (this.t === 8) this.se('slide');
        if (this.t < SCRATCH_FRAMES.pull) return;
        this.card++;
        if (this.card < SCRATCH_OFF.cards) return this.toDeal();
        this.card = 0;
        return this.toCard();
      case 'card-in':
        if (this.t >= SCRATCH_FRAMES.cardIn) {
          this.se('start');
          this.go('start');
        }
        return;
      case 'start':
        if (this.t >= SCRATCH_FRAMES.start) {
          this.cursor = 4;
          this.go('scratch');
        }
        return;
      case 'scratch':
        return this.scratch(input);
      case 'confirm': {
        const c = this.confirm!;
        let answer: boolean | null = null;
        if (input.tap === 'yes' || input.tap === 'no') answer = input.tap === 'yes';
        else if (pressed('up') || pressed('down')) c.yes = !c.yes;
        else if (pressed('a')) answer = c.yes;
        else if (pressed('b')) answer = false;
        if (answer === null) return;
        this.confirm = null;
        if (!answer) {
          this.go('scratch');
          // State 11: the stylus must lift before scratching goes on.
          this.last = null;
          return;
        }
        return this.endCard();
      }
      case 'win': {
        const hold = this.ditto ? SCRATCH_FRAMES.dittoWait + SCRATCH_FRAMES.mosaic : 0;
        if (this.ditto && this.t === SCRATCH_FRAMES.dittoWait) this.se('ditto');
        if (this.t >= hold + SCRATCH_FRAMES.banner) this.endCard();
        return;
      }
      case 'lose':
        if (this.t >= SCRATCH_FRAMES.lose) this.endCard();
        return;
      case 'card-out':
        if (this.t >= SCRATCH_FRAMES.cardOut) this.toCard();
        return;
      case 'fade-out':
        if (this.t >= SCRATCH_FRAMES.fadeOutDelay + SCRATCH_FRAMES.fade) this.done = true;
        return;
    }
  }

  private toDeal(): void {
    this.se('slide');
    this.go('deal');
  }

  /** State_SetupScratchCard: a new deal for the card. */
  private toCard(): void {
    this.deal = dealScratchCard(this.rng, this.tables);
    this.allowed.clear();
    this.revealed = [];
    this.pair = false;
    this.erased = [];
    this.win = null;
    this.marks.fill(0);
    this.last = null;
    this.sweepAt = 0;
    this.se('slide');
    this.go('card-in');
  }

  /** The card is over (won, lost or stopped): the next one slides in, or the app fades out after the third. */
  private endCard(): void {
    if (this.scratching) this.events.push({ stop: 'scratch' });
    this.scratching = false;
    this.card++;
    if (this.card >= SCRATCH_OFF.cards) this.go('fade-out');
    else {
      this.se('slide');
      this.go('card-out');
    }
  }

  private scratch(input: ScratchInput): void {
    // The keys: the cursor moves over the cells; A held sweeps the cell; B asks to stop the card.
    const pressed = (b: Button) => input.pressed.includes(b);
    for (const [b, dx, dy] of [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]] as const) {
      if (!pressed(b)) continue;
      const x = Math.min(2, Math.max(0, (this.cursor % 3) + dx));
      const y = Math.min(2, Math.max(0, Math.floor(this.cursor / 3) + dy));
      if (x + y * 3 !== this.cursor) this.sweepAt = 0;
      this.cursor = x + y * 3;
    }
    let samples: { x: number; y: number }[] = [];
    if (input.stylus) {
      const p = input.stylus;
      const from = this.last;
      if (from) {
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(p.x - from.x), Math.abs(p.y - from.y)) / 2));
        for (let k = 1; k <= n; k++) samples.push({ x: Math.round(from.x + ((p.x - from.x) * k) / n), y: Math.round(from.y + ((p.y - from.y) * k) / n) });
      } else samples = [p];
      this.last = p;
    } else {
      this.last = null;
      if (input.held.includes('a')) {
        const path = sweep(this.cursor);
        for (let k = 0; k < SWEEP_PER_FRAME; k++) samples.push(path[(this.sweepAt + k) % path.length]!);
        this.sweepAt = (this.sweepAt + SWEEP_PER_FRAME) % path.length;
      }
    }
    const point = samples.at(-1);
    const touched = point ? SCRATCH_CELL_BOXES.findIndex((b) => inBox(b, point)) : -1;
    if (touched >= 0) {
      if (this.allowed.size < SCRATCH_OFF.toScratch) this.allowed.add(touched);
      if (this.allowed.has(touched)) {
        for (const s of samples) this.mark(s);
        this.reveal(touched);
        const b = SCRATCH_CELL_BOXES[touched]!;
        for (const s of samples) if (inBox(b, s)) this.erased.push(s.x, s.y);
        if (!this.scratching) this.se('scratch');
        this.scratching = true;
      }
      const values = this.revealed.map((c) => this.deal.cells[c]!);
      if (values.length >= 2) {
        const d = SCRATCH_OFF.ditto;
        if (values[0] === values[1] || values[0] === d || values[1] === d) this.pair = true;
      }
      const value = scratchWin(values);
      if (value !== null) {
        this.events.push({ stop: 'scratch' });
        this.scratching = false;
        this.won[this.card] = scratchPrize(this.deal, value, this.tables);
        this.win = { value, mons: values.slice(0, 3) };
        this.ditto = values.slice(0, 3).includes(SCRATCH_OFF.ditto);
        this.se('win');
        this.go('win');
        return;
      }
      if (this.revealed.length >= SCRATCH_OFF.toScratch) {
        this.events.push({ stop: 'scratch' });
        this.scratching = false;
        this.se('lose');
        this.go('lose');
        return;
      }
    } else if (this.scratching) {
      this.events.push({ stop: 'scratch' });
      this.scratching = false;
    }
    if (input.tap === 'skip' || pressed('b')) {
      this.se('button');
      this.confirm = { yes: true };
      this.go('confirm');
    }
  }

  /** MarkScratchedPixelsAtPoint: the 6×6 square from (x − 3, y − 3), inside the region (its 0 row and column excluded). */
  private mark(p: { x: number; y: number }): void {
    for (let y = -3; y < 3; y++)
      for (let x = -3; x < 3; x++) {
        const px = p.x + x;
        const py = p.y + y;
        if (px > 0 && px < REGION.width && py > 0 && py < REGION.height) this.marks[px + py * REGION.width] = 1;
      }
  }

  /** CheckIfCellIsRevealed. */
  private reveal(cell: number): void {
    if (this.revealed.includes(cell)) return;
    const [left, top] = REVEAL_AT[cell]!;
    let n = 0;
    for (let y = top; y < top + REVEAL.height; y++) for (let x = left; x < left + REVEAL.width; x++) n += this.marks[y * REGION.width + x]!;
    if (n < REVEAL.pixels) return;
    this.se('reveal');
    this.revealed.push(cell);
  }

  /** The fade (0 shown … 16 black). */
  fade(): number {
    if (this.phase === 'fade-in') return Math.round(16 * (1 - this.t / SCRATCH_FRAMES.fade));
    if (this.phase === 'fade-out') return Math.round(16 * Math.min(1, Math.max(0, this.t - SCRATCH_FRAMES.fadeOutDelay) / SCRATCH_FRAMES.fade));
    return 0;
  }
}

const inBox = (b: { top: number; bottom: number; left: number; right: number }, p: { x: number; y: number }) => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom;
