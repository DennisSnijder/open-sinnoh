/**
 * The first-run setup on the ROM page, while the ROM imports. Two short stages, each only for what this device has not
 * answered: whether to send error reports (a question with no default: nothing is sent before a clear yes), then the
 * choices that have a usual answer (text speed, visual style, menus), together on one panel, which stays until Start
 * playing. Each choice is stored at once where the title's setup (title/setup.ts) keeps it. A question counts as answered
 * once picked, or for the panel once the player starts with it on screen (`finish`); what was never shown is asked there.
 * Johto is not a question here: it has its own place in the window (rom-screen.ts).
 *
 * Keys: Tab moves between the controls, up and down between the question's answers (the cursor follows focus), left and
 * right pick a value of a choice. The pad drives the same controls (pad-nav.ts).
 */
import { choices, h, pick, row, snapPixels, typeText } from '@opensinnoh/ui';
import { reportsAnswered } from './telemetry/settings.ts';
import { setReportsEnabled } from './telemetry/index.ts';
import { ASK, readAnswered, storeAnswered, type SetupQuestion } from './title/setup-questions.ts';
import { OPTIONS_KEY, parseOptions, storeOption } from './ui/options-store.ts';
import { readVisuals, storeVisuals, VISUAL_STYLES, visualStyleChosen } from './visuals.ts';
import { MENU_STYLES, menuStyleChosen, readMenuStyle, storeMenuStyle } from './menu-style.ts';
import { S } from './strings/index.ts';

/** Marks a question answered on this device. */
export function answered(q: SetupQuestion): void {
  const err = storeAnswered(q);
  if (err) console.warn(`the setup's answers are kept for this visit only: ${err}`);
}

function storedTextSpeed(): number {
  try {
    return parseOptions(localStorage.getItem(OPTIONS_KEY)).options.textSpeed;
  } catch {
    return parseOptions(null).options.textSpeed;
  }
}

interface Choice {
  id: 'textSpeed' | 'visualStyle' | 'menuStyle';
  /** Whether this device has not chosen it yet. */
  open(): boolean;
  /** The choice as it is stored: the usual one until the player picks. */
  value(): number;
  /** Stores choice `i`; returns the storage error, or null. */
  store(i: number): string | null;
}

/** The panel's choices, in order. */
const CHOICES: readonly Choice[] = [
  { id: 'textSpeed', open: () => true, value: storedTextSpeed, store: (i) => storeOption('textSpeed', i) },
  {
    id: 'visualStyle',
    open: () => !visualStyleChosen(),
    value: () => VISUAL_STYLES.indexOf(readVisuals().style),
    store: (i) => storeVisuals({ ...readVisuals(), style: VISUAL_STYLES[i]! }),
  },
  {
    id: 'menuStyle',
    // A new device only: a player past the setup finds it in Options.
    open: () => !readAnswered().includes('visualStyle') && !visualStyleChosen() && !menuStyleChosen(),
    value: () => MENU_STYLES.indexOf(readMenuStyle()),
    store: (i) => storeMenuStyle(MENU_STYLES[i]!),
  },
];

/** The questions still open on this device. */
export function pendingQuestions(): SetupQuestion[] {
  const done = readAnswered();
  return [...(reportsAnswered() || done.includes('reports') ? [] : ['reports' as const]), ...CHOICES.filter((c) => !done.includes(c.id) && c.open()).map((c) => c.id)];
}

export class FirstRun {
  readonly root = h('section', 'fr');
  private readonly choices: readonly Choice[];
  /** The error reports question is on screen, unanswered. */
  asking: boolean;

  /** `onAnswered`: the question was answered (Start playing may take the keyboard). */
  constructor(
    questions: readonly SetupQuestion[],
    private readonly onAnswered: () => void,
  ) {
    this.choices = CHOICES.filter((c) => questions.includes(c.id));
    this.asking = questions.includes('reports');
    this.root.id = 'wizard';
    this.root.setAttribute('aria-labelledby', 'fr-q');
    this.draw();
  }

  /** The keyboard goes to the stage's heading: what is asked is read first, and Tab goes on to its first control. */
  focus(): void {
    this.root.querySelector<HTMLElement>('#fr-q')!.focus({ preventScroll: true });
  }

  /** Start playing: the panel's choices were on screen, so they stand as they are. */
  finish(): void {
    if (!this.asking) for (const c of this.choices) answered(c.id);
  }

  private draw(): void {
    this.root.replaceChildren(this.asking ? this.question() : this.panel());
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

  /** The choices with a usual answer; with none open, only that everything can be changed later. */
  private panel(): HTMLElement {
    return h('div', 'fr-step os-enter', this.heading(S.title.yourWay, S.title.changeLater), h('div', 'fr-rows', ...this.choices.map((c) => this.choice(c))));
  }

  private choice(c: Choice): HTMLElement {
    const ask = ASK[c.id];
    const control = pick(ask.entries.map((e) => e.label), c.value(), {
      label: ask.title,
      onPick: (i) => {
        const err = c.store(i);
        if (err) console.warn(`the ${c.id} choice is kept for this visit only: ${err}`);
        answered(c.id);
        describe(i, true);
      },
    });
    const r = row(ask.title, '', control);
    r.dataset.question = c.id;
    const desc = r.querySelector<HTMLElement>('.desc')!;
    desc.setAttribute('aria-live', 'polite');
    // What the choice does; the text speed shows it, typed at that speed.
    const describe = (i: number, picked: boolean) => {
      if (c.id === 'textSpeed' && picked) typeText(desc, S.title.speedSample, i);
      else desc.textContent = ask.entries[i]!.description ?? S.title.speedSample;
    };
    describe(c.value(), false);
    return r;
  }
}
