/**
 * How the game should look, asked by Professor Rowan in the middle of NEW GAME's intro (packages/menus `IntroLook`): the
 * text speed on a line typed at it, the visual style on a place of the game (look-preview.ts), the menu style on the
 * party page. An answer shows itself while the cursor is on it and is stored, where Options keeps it, once taken. Only
 * what this device has not answered is asked; bases without Rowan's intro ask in the title's setup (setup.ts).
 */
import type { IntroLook, IntroQuestion } from '@opensinnoh/menus';
import type { LookPreview } from '../look-preview.ts';
import { S } from '../strings/index.ts';
import type { SetupQuestion } from './setup-questions.ts';

export type LookQuestion = Extract<SetupQuestion, 'textSpeed' | 'visualStyle' | 'menuStyle'>;
export const isLookQuestion = (q: SetupQuestion): q is LookQuestion => q === 'textSpeed' || q === 'visualStyle' || q === 'menuStyle';

/** The town the styles are shown in (look-preview.ts). A base without it, or without Rowan's intro, asks in the title's setup. */
export const PREVIEW_ZONE = 'MAP_HEADER_TWINLEAF_TOWN';

export interface LookDeps {
  questions: readonly LookQuestion[];
  /** The choice as it is stored, the usual one before any. */
  now(q: LookQuestion): number;
  /** Stores and applies a choice. */
  answer(q: LookQuestion, choice: number): void;
  /** Visual style `i` is the one drawn, stored or not. */
  showStyle(i: number): void;
  /** Builds the place and the team, off the screen. */
  preview(): Promise<LookPreview>;
  /** The place comes onto the screen under the title, or goes off it, with the stored style again. */
  showPlace(on: boolean): void;
  onError(e: Error): void;
}

/** The questions while the intro runs. */
export interface LookRun {
  readonly look: IntroLook;
  /** The text speed the cursor is on, or that was chosen. */
  speed(): number;
  tick(): void;
  /** Each display frame. */
  draw(alpha: number): void;
  end(): void;
}

export function askLook(deps: LookDeps): LookRun {
  let speed = deps.now('textSpeed');
  let modern = false;
  let preview: LookPreview | null = null;
  let party: LookPreview['party'] | null = null;
  let shown = false;
  let over = false;
  const { rowan } = S;
  const about: Record<LookQuestion, Pick<IntroQuestion, 'stage' | 'ask' | 'entries' | 'show'>> = {
    textSpeed: { stage: 'rowan', ...rowan.speed, show: (i) => void (speed = i) },
    visualStyle: { stage: 'place', ...rowan.look, show: deps.showStyle },
    menuStyle: { stage: 'party', ...rowan.menus, show: (i) => void (modern = i === 1) },
  };
  /**
   * Each style is drawn once by day and by night before any is shown (a picture a frame, off the screen, while Rowan
   * talks): the first time compiles its shaders, which would hold the first press.
   */
  const toWarm = !deps.questions.includes('visualStyle') ? [] : [0, 1, 2].flatMap((style) => (['day', 'night'] as const).map((time) => ({ style, time })));
  const warm = (p: LookPreview) => {
    const next = toWarm[0]!;
    deps.showStyle(next.style);
    p.hold(next.time);
    p.render(1);
    if (p.loading()) return;
    toWarm.shift();
    if (!toWarm.length) p.hold(null);
  };
  deps.preview().then((p) => {
    if (over) return p.dispose();
    preview = p;
    party = p.party;
  }, deps.onError);
  /** The place goes off the screen for good: its memory is free for what comes. */
  const leave = () => {
    shown = false;
    deps.showPlace(false);
    preview?.dispose();
    preview = null;
  };
  return {
    look: {
      questions: deps.questions.map((q) => ({ ...about[q], start: deps.now(q), pick: (i) => deps.answer(q, i) })),
      closing: rowan.closing,
      ready: () => !!party && !toWarm.length,
      place(on) {
        if (!on) return leave();
        shown = true;
        deps.showPlace(true);
      },
      party: () => ({ view: party!, modern }),
    },
    speed: () => speed,
    tick() {
      if (shown) preview?.tick();
    },
    draw(alpha) {
      if (!preview) return;
      if (toWarm.length) warm(preview);
      else if (shown) preview.render(alpha);
    },
    end() {
      if (over) return;
      over = true;
      leave();
    },
  };
}
