/**
 * The first-run question on the ROM page, while the ROM imports: whether to send error reports and to link visits. It has no
 * default: no report is sent and nothing linked before a clear yes. How the game should look (text speed, visual style, menus) is Professor Rowan's to
 * ask, where it can be seen (title/look-questions.ts); once the reports are answered the page says so. What was never
 * answered here the title's setup asks (title/setup.ts). Johto is not a question here: it has its own place in the
 * window (rom-screen.ts).
 *
 * Keys: Tab moves between the controls, up and down between the answers (the cursor follows focus). The pad drives the
 * same controls (pad-nav.ts).
 */
import { choices, h, snapPixels } from '@opensinnoh/ui';
import { reportsAnswered } from './telemetry/settings.ts';
import { setReportsEnabled } from './telemetry/index.ts';
import { allowLinks } from './telemetry/analytics.ts';
import { ASK, readAnswered, storeAnswered, type SetupQuestion } from './title/setup-questions.ts';
import { S } from './strings/index.ts';

/** Marks a question answered on this device. */
export function answered(q: SetupQuestion): void {
  const err = storeAnswered(q);
  if (err) console.warn(`the setup's answers are kept for this visit only: ${err}`);
}

/** Whether the reports question is still open on this device. */
export const reportsOpen = (): boolean => !reportsAnswered() && !readAnswered().includes('reports');

export class FirstRun {
  readonly root = h('section', 'fr');
  /** The question is on screen, unanswered. */
  asking = true;

  /** `onAnswered`: the question was answered (Start playing may take the keyboard). */
  constructor(private readonly onAnswered: () => void) {
    this.root.id = 'wizard';
    this.root.setAttribute('aria-labelledby', 'fr-q');
    this.draw();
  }

  /** The keyboard goes to the stage's heading: what is asked is read first, and Tab goes on to its first control. */
  focus(): void {
    this.root.querySelector<HTMLElement>('#fr-q')!.focus({ preventScroll: true });
  }

  private draw(): void {
    this.root.replaceChildren(this.asking ? this.question() : h('div', 'fr-step os-enter', this.heading(S.title.allSet, S.title.rowanAsks)));
    snapPixels(this.root);
  }

  private heading(title: string, text: string): HTMLElement {
    const q = h('h3', 'fr-q', title);
    q.id = 'fr-q';
    q.tabIndex = -1;
    return h('div', 'fr-ask', q, h('p', 'fr-text', text));
  }

  private question(): HTMLElement {
    const ask = ASK.reports;
    const list = choices(ask.entries, -1, {
      label: ask.title,
      onPick: (i) => {
        const err = setReportsEnabled(i === 0);
        if (err) console.warn(`the error reports setting is kept for this visit only: ${err}`);
        const unlinked = allowLinks(i === 0);
        if (unlinked) console.warn(`visits stay unlinked: ${unlinked}`);
        answered('reports');
        this.asking = false;
        this.draw();
        this.focus();
        this.onAnswered();
      },
    });
    list.classList.add('fr-choices');
    list.dataset.question = 'reports';
    const buttons = [...list.querySelectorAll<HTMLButtonElement>('.os-choice')];
    // One cursor: it follows focus and the pointer, and the arrows move it.
    const moveCursor = (b: HTMLButtonElement) => buttons.forEach((x) => x.classList.toggle('is-cursor', x === b));
    for (const b of buttons) {
      b.addEventListener('focus', () => moveCursor(b));
      b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && moveCursor(b));
    }
    const step = h('div', 'fr-step os-enter', this.heading(ask.title, ask.text), list);
    step.addEventListener('keydown', (e) => {
      // From the heading (-1) too: down is the first answer.
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const to = e.key === 'ArrowDown' ? Math.min(buttons.length - 1, at + 1) : e.key === 'ArrowUp' ? Math.max(0, at - 1) : null;
      if (to === null) return;
      e.preventDefault();
      buttons[to]!.focus();
    });
    return step;
  }
}
