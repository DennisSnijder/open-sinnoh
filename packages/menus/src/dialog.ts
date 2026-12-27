/**
 * The message box and YES/NO window the menu apps share (decomp Window_DrawMessageBox… with a text printer, and
 * Menu_MakeYesNoChoice). A message prints at the player's text speed as the DS's printer does (packages/text
 * `TextPrinter`: a fresh A or B speeds it up, `{wait n}` codes run the screen's sounds); a screen whose DS app draws its
 * messages at once (TEXT_SPEED_INSTANT, NO_TRANSFER) makes its dialog `instant`. A printed message takes A or B (or a tap on
 * the box, `next`) and runs its continuation, without an arrow and silent unless the app plays a sound (`press`); a question opens YES/NO once printed, B answering no; a prompt (`tell`) goes
 * on by itself and stays up. A tap while it still prints finishes it (our addition: the DS has no touch here);
 * `{pause}` and sounds keep their time.
 * The app stack drives the dialog of its top screen (`Screen.dialog`); a scene that reads its own input calls `run`.
 */
import type { Button } from '@opensinnoh/core';
import type { AppMessage, AppYesNo, InputFrame } from '@opensinnoh/contracts';
import { TextPrinter, type PrintOp } from '@opensinnoh/text';
import { takeOne, type Step } from './stack.ts';

type Input = { button: Button } | { tap: string };

/** A message to print: its characters and codes (`MenuText.print`). */
export interface Text {
  readonly ops: readonly PrintOp[];
}

export interface DialogOptions {
  yes: string;
  no: string;
  /** Plays a sound effect by its SDAT index. */
  sound(source: number): void;
  /** Render calls per character (`TEXT_SPEED`), asked at each message. */
  speed(): number;
  /** The printer's `{wait n}` callback (decomp TextPrinterCallback): plays its sound, or true while it waits for one. */
  cues?: (param: number) => boolean;
  /** Any tap goes on after a printed message, which is not a button of its own (the battle's party and bag, BattlePartyTask_AwaitingInput). */
  anyTap?: true;
}

type Shown =
  | { kind: 'say'; then: () => Step; press: number | undefined; printed: () => void }
  | { kind: 'ask'; then: (yes: boolean) => Step; cursor: 0 | 1 }
  | { kind: 'tell'; then: () => Step };

/** Render calls in a 30 Hz tick. */
const CALLS = 2;

export class Dialog {
  private printer: TextPrinter | null = null;
  private shown: Shown | null = null;
  /** The texts after the one in the box. */
  private rest: Text[] = [];
  private endsInClear = false;
  /** A tap finishes the page. */
  private rush = false;

  constructor(private readonly o: DialogOptions) {}

  /**
   * Prints `texts`, each waiting for A/B, then runs `then`. `press`: the sound the DS app plays for the last one's press (most
   * play none); `printed`: what the DS does as the last one's text ends, before the press.
   */
  say(texts: Text | readonly Text[], then: () => Step = () => undefined, o: { press?: number; printed?: () => void } = {}): Step {
    return this.open(texts, { kind: 'say', then, press: o.press, printed: o.printed ?? (() => undefined) });
  }

  /** Prints `texts` (all but the last wait), then YES/NO with the cursor on `cursor` (0 YES, 1 NO). */
  confirm(texts: Text | readonly Text[], then: (yes: boolean) => Step, cursor: 0 | 1 = 0): Step {
    return this.open(texts, { kind: 'ask', then, cursor });
  }

  /** Prints a prompt, then runs `then` without a press; the text stays until the next message or `clear`. */
  tell(text: Text, then: () => Step = () => undefined): Step {
    return this.open(text, { kind: 'tell', then });
  }

  clear(): void {
    this.printer = null;
    this.shown = null;
  }

  private open(texts: Text | readonly Text[], shown: Shown): Step {
    const all = 'ops' in texts ? [texts] : [...texts];
    if (!all.length) throw new Error('dialog: a message without text');
    this.shown = shown;
    this.rest = all;
    return this.next();
  }

  private next(): Step {
    const { ops } = this.rest.shift()!;
    this.endsInClear = ops.at(-1)?.kind === 'clear';
    this.rush = false;
    this.printer = new TextPrinter(ops, { speed: this.o.speed(), canSpeedUp: true, ...(this.o.cues ? { callback: this.o.cues } : {}) });
    return this.printer.done ? this.ended() : undefined;
  }

  /** The text's end. A text that ends in a `{clear}` has had its press. */
  private ended(): Step {
    const s = this.shown!;
    if (this.rest.length) return this.endsInClear ? this.next() : undefined;
    if (s.kind === 'tell') return s.then();
    if (s.kind !== 'say') return;
    s.printed();
    return this.endsInClear ? this.dismiss(s) : undefined;
  }

  private dismiss(s: Extract<Shown, { kind: 'say' }>): Step {
    this.clear();
    return s.then();
  }

  /** The text still prints, or waits inside it. */
  get printing(): boolean {
    return this.printer !== null && !this.printer.done;
  }

  /** The dialog takes the input: all but a prompt that has been printed. */
  get active(): boolean {
    return this.printing || (this.shown !== null && this.shown.kind !== 'tell');
  }

  message(): AppMessage | null {
    const p = this.printer;
    if (!p) return null;
    const text = p.text();
    if (!p.done && !p.waiting) {
      // For a render call after a press the box still shows the old page.
      const page = p.page();
      return { text, waiting: false, page: page.startsWith(text) ? page : text, ...(p.lastPage ? {} : { arrow: true }), ...(this.shown!.kind !== 'say' && !this.rest.length && p.lastPage ? { asks: true } : {}) };
    }
    return { text, waiting: p.waiting || (!this.o.anyTap && this.shown!.kind === 'say') || this.rest.length > 0, ...(p.waiting ? { arrow: true } : {}) };
  }

  yesNo(): AppYesNo | null {
    const s = this.shown;
    return s?.kind === 'ask' && this.printer!.done && !this.rest.length ? { yes: this.o.yes, no: this.o.no, cursor: s.cursor } : null;
  }

  /** One tick of printing (`printing`); the tick's input is the printer's. */
  print(f: InputFrame): Step {
    const p = this.printer!;
    const tapped = f.tap !== undefined;
    if (tapped && !p.waiting) this.rush = true;
    const pressed = f.pressed.includes('a') || f.pressed.includes('b') || (tapped && !this.rush);
    const held = f.held.includes('a') || f.held.includes('b');
    for (let i = 0; !p.done && (i < CALLS || (this.rush && !p.held)); i++) {
      if (p.waiting && this.rush) {
        this.rush = false;
        break;
      }
      if (p.subStep({ pressed, held })) this.o.sound(1500);
    }
    return p.done ? this.ended() : undefined;
  }

  /** Takes the input of a printed message or question. */
  input(i: Input): Step {
    const s = this.shown;
    if (!s || !this.printer?.done) throw new Error('dialog: input without a printed message');
    if (s.kind === 'say' || this.rest.length) {
      const advance = 'tap' in i ? this.o.anyTap || i.tap === 'next' || i.tap === 'back' : i.button === 'a' || i.button === 'b';
      if (!advance) return;
      if (this.rest.length) return this.next();
      if (s.kind !== 'say') return;
      if (s.press !== undefined) this.o.sound(s.press);
      return this.dismiss(s);
    }
    if (s.kind !== 'ask') throw new Error('dialog: a prompt takes no input');
    let answer: boolean | null = null;
    if ('tap' in i) {
      if (i.tap === 'yes') answer = true;
      else if (i.tap === 'no' || i.tap === 'back') answer = false;
    } else if (i.button === 'up' || i.button === 'down') {
      s.cursor = s.cursor === 0 ? 1 : 0;
      this.o.sound(1500);
    } else if (i.button === 'a') answer = s.cursor === 0;
    else if (i.button === 'b') answer = false;
    if (answer === null) return;
    this.o.sound('tap' in i && (i.tap === 'yes' || i.tap === 'no') ? 1508 : 1500);
    this.clear();
    return s.then(answer);
  }

  /** A tick's printing or input, for a scene that reads its own. */
  run(f: InputFrame): Step {
    if (this.printing) return this.print(f);
    const inputs: Input[] = [...f.pressed.map((button) => ({ button })), ...(f.tap === undefined ? [] : [{ tap: f.tap }])];
    let step: Step;
    if (this.active) takeOne(inputs, (i) => void (step = this.input(i)), () => (step ? null : [this.message(), this.yesNo()]));
    return step;
  }
}
