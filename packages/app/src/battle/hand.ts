/**
 * The catching lesson's pointing hand (decomp battle/indicator.c), drawn over the button it presses: the command card's
 * (`BattleView.hand`) or the bag's (`BagView.hand`), whichever drawing of the bag the player has. It is the starter
 * choice's hand; a base without the picture shows none, and the button still moves as it is pressed.
 */
import { reducedMotion } from '@opensinnoh/render/motion';
import { HAND_TICKS, handDy } from '@opensinnoh/contracts';
import { el } from '../ui/core.ts';
import type { Art } from '../ui/art.ts';

/** The hand's place is 24 DS px over its button's middle, where its finger comes down (battle_subscreen.c). */
const ABOVE = 24;
const SHEET = 'choose_starter/cursor';

export class LessonHand {
  readonly el = el('div', 'lesson-hand');
  private readonly calm = reducedMotion();
  private drawn = '';
  private pressed: Element | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly art: Art,
  ) {
    this.el.hidden = true;
    this.el.setAttribute('aria-hidden', 'true');
  }

  /** Over the button `selector` finds, `age` ticks after it came, at `scale` CSS px a DS px. */
  show(selector: string, age: number, scale: number): void {
    const button = this.root.querySelector(selector);
    // The bag draws itself after the battle: its new page is there a frame later.
    if (!button) return this.hide();
    const down = age >= HAND_TICKS.press;
    this.press(down ? button : null);
    const key = `${scale}|${devicePixelRatio}`;
    if (key !== this.drawn) {
      this.drawn = key;
      const picture = this.art.cells(SHEET, [0], scale);
      this.el.replaceChildren(...(picture ? [picture] : []));
    }
    const cell = this.art.sheet(SHEET)?.cells[0];
    this.el.hidden = !cell;
    if (!cell) return;
    const [r, room] = [button.getBoundingClientRect(), this.root.getBoundingClientRect()];
    const dy = this.calm.matches && !down ? 0 : handDy(age);
    const dpr = devicePixelRatio || 1;
    const snap = (v: number) => `${Math.round(v * dpr) / dpr}px`;
    this.el.style.left = snap(r.left - room.left + r.width / 2 - cell.ox * scale);
    this.el.style.top = snap(r.top - room.top + r.height / 2 + (dy - ABOVE - cell.oy) * scale);
  }

  hide(): void {
    this.press(null);
    this.el.hidden = true;
  }

  private press(button: Element | null): void {
    if (button === this.pressed) return;
    this.pressed?.classList.remove('is-hand-pressed');
    button?.classList.add('is-hand-pressed');
    this.pressed = button;
  }
}
