/**
 * Messages that print letter by letter (`AppMessage.page`). The screens draw the whole page at once, laid out as it will
 * stand; `Letters` then hides what is not printed yet and shows it letter by letter in place. So nothing re-wraps, a
 * finger's box is not replaced under it, and screen readers get the whole message once. While it prints the box has the
 * class `printing` and not `waiting`: no arrow yet, if it gets one (`arrow`: more text follows).
 */
import type { AppMessage, AppView } from '@opensinnoh/contracts';
import { spokenText } from '@opensinnoh/text';
import { wordsOf } from './pixel-font.ts';

/** What messages are drawn in: the box (or its text) that says `text`. */
export function says(box: HTMLElement, text: string): HTMLElement {
  box.dataset.says = text;
  return box;
}

type WithMessage = { message: AppMessage | null };
const printingOf = (v: { message?: unknown } | null | undefined): AppMessage | null => {
  const m = v?.message as AppMessage | null | undefined;
  return m?.page === undefined ? null : m;
};
/** A printing message as it stands once printed: a press goes on, or (`asks`) its answers come. */
const whole = <T extends WithMessage>(v: T): T => ({ ...v, message: { text: v.message!.page!, waiting: true, ...(v.message!.arrow ? { arrow: true } : {}), ...(v.message!.asks ? { asks: true } : {}) } });

/** The view to draw, and the message that prints in it. */
export function settle(view: AppView): { view: AppView; printing: AppMessage | null } {
  const top = printingOf(view as WithMessage);
  if (top) return { view: whole(view as AppView & WithMessage), printing: top };
  // The signature's prompt and a contest round's host speak inside their screens.
  if (view.app === 'trainer-card') {
    const printing = printingOf(view.signing);
    if (printing) return { view: { ...view, signing: whole(view.signing!) }, printing };
  }
  if (view.app === 'contest') {
    const printing = printingOf(view.round as WithMessage | null);
    if (printing) return { view: { ...view, round: whole(view.round as typeof view.round & WithMessage) }, printing };
  }
  return { view, printing: null };
}

/** The names of the highlights over a Modern message's letters (modern.css). */
const UNPRINTED = 'unprinted';
const PRINTED = 'printed';

export class Letters {
  private shown = '';
  private box: HTMLElement | null = null;

  constructor(private readonly measure: (s: string) => number) {}

  get printing(): boolean {
    return this.box !== null;
  }

  /** After each draw. */
  show(root: HTMLElement, m: AppMessage | null): void {
    const box = m ? [...root.querySelectorAll<HTMLElement>('[data-says]')].find((b) => b.dataset.says === m.page) ?? null : null;
    if (this.box && this.box !== box) {
      this.reveal(this.box, this.box.dataset.says!);
      this.box.classList.replace('printing', 'waiting');
      this.box = null;
      this.shown = '';
    }
    if (!m || !box) return;
    if (this.box === box && this.shown === m.text) return;
    box.classList.remove('waiting');
    box.classList.add('printing');
    this.box = box;
    this.shown = m.text;
    this.reveal(box, m.text);
  }

  private reveal(box: HTMLElement, text: string): void {
    const flow = box.matches('.px-flow') ? box : box.querySelector<HTMLElement>('.px-flow');
    if (flow) this.revealWords(flow, box.dataset.says!, text.length);
    else highlightAfter(box, box.dataset.says!, text);
  }

  /** The DS font's words (pixel-font.ts `flow`: a canvas each, line by line). */
  private revealWords(flow: HTMLElement, page: string, printed: number): void {
    let at = 0;
    page.split('\n').forEach((line, i) => {
      const words = flow.querySelectorAll<HTMLElement>('.px-flow-line')[i]!.children;
      wordsOf(line).forEach(({ word, start }, n) => {
        const letters = Math.min(word.length, Math.max(0, printed - at - start));
        const hidden = letters === word.length ? 0 : 1 - this.measure(word.slice(0, letters)) / this.measure(word);
        (words[n] as HTMLElement).style.clipPath = hidden ? `inset(0 ${hidden * 100}% 0 0)` : '';
      });
      at += line.length + 1;
    });
  }
}

/**
 * The Modern menus' text (modern.ts `gameText`: lines joined, ♂ and ♀ as icons): a highlight without colour over the rest,
 * which changes nothing a screen reader hears. Browsers without the CSS Custom Highlight API show the page at once.
 */
function highlightAfter(box: HTMLElement, page: string, text: string): void {
  if (!('highlights' in CSS)) return;
  const joined = (s: string) => spokenText(s).replace(/\s*\n\s*/g, ' ');
  let left = joined(text).length;
  const range = document.createRange();
  range.selectNodeContents(box);
  for (const node of box.childNodes) {
    const letters = node instanceof Text ? node.length : 1;
    if (node instanceof Element) (node as HTMLElement).style.opacity = left > 0 ? '' : '0';
    if (left >= 0 && left <= letters) {
      if (node instanceof Text) range.setStart(node, left);
      else range.setStartAfter(node);
    }
    left -= letters;
  }
  if (text === page) {
    CSS.highlights.delete(UNPRINTED);
    CSS.highlights.delete(PRINTED);
    return;
  }
  const printed = document.createRange();
  printed.setStart(box, 0);
  printed.setEnd(range.startContainer, range.startOffset);
  CSS.highlights.set(UNPRINTED, new Highlight(range));
  CSS.highlights.set(PRINTED, new Highlight(printed));
}
