/**
 * Driving the title's DS screens before a game (packages/app/src/title): the setup and Rowan's intro, by keys on
 * desktop and by taps on the phone, through the DOM they draw (message box, choice windows, the Poké Ball's button,
 * the avatars, the naming keyboard). The title runs its own 30 Hz loop; `fastTitle` runs that loop's clock faster.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { strings } from '../../packages/app/src/strings/all.ts';
import type { Strings } from '../../packages/app/src/strings/index.ts';

/** Waits until the title has run `n` more ticks (or changed phase, which restarts its frame count). */
export async function ticks(page: Page, n: number): Promise<void> {
  const at = await page.evaluate(() => ({ phase: window.openSinnohTitle?.phase, frame: window.openSinnohTitle?.frame ?? 0 }));
  await page.waitForFunction(({ phase, frame, n }) => !window.openSinnohTitle || window.openSinnohTitle.phase !== phase || window.openSinnohTitle.frame >= frame + n, { ...at, n });
}

/** InputState retains short taps for one frame. Release before waiting so a slow poll cannot repeat the key. */
export async function press(page: Page, code: string): Promise<void> {
  await page.keyboard.press(code);
  await ticks(page, 2);
}

/** The setup's answers stored as given, so the title goes straight to the main menu (specs that test something else). */
// Auto quality off: software GL is slow enough to set it off in any spec that picks an enhanced style.
export const SETUP_DONE = { 'lantern-nds:setup': '["reports","addon","textSpeed","visualStyle"]', 'lantern-nds:error-reports': 'false', 'lantern-nds:auto-quality': 'off' };

export async function skipSetup(page: Page): Promise<void> {
  await page.addInitScript((entries) => {
    for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
  }, SETUP_DONE);
}

/** How much faster `fastTitle` and `fastOpening` run: 4 ticks per 60 Hz frame, under the loop's catch-up cap (MAX_CATCH_UP). */
const FAST = 8;

declare global {
  interface Window {
    /** `fastTitle`'s speed while the title is up. */
    titleSpeed?: number;
    /** `fastOpening`'s speed; 1 once the opening's message waits. */
    openingSpeed?: number;
    /** The page's clock is `fastClock`'s. */
    fastClock?: true;
  }
}

/**
 * The page's clock (animation frame times and `performance.now()`) at `titleSpeed` and `openingSpeed`: once a page, however
 * many helpers ask. In real time while a key is down: a short press on a busy machine must not last the 8 ticks that
 * start the d-pad's repeat.
 */
async function fastClock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (window.fastClock) return;
    window.fastClock = true;
    const now = performance.now.bind(performance);
    const frame = window.requestAnimationFrame.bind(window);
    let real = now();
    let shown = real;
    const down = new Set<string>();
    // Down before the time up to it is counted: the next frame's ticks all see the key.
    window.addEventListener('keydown', (e) => (down.add(e.code), at(now())), true);
    window.addEventListener('keyup', (e) => (at(now()), down.delete(e.code)), true);
    window.addEventListener('blur', () => down.clear());
    const speed = () => (down.size ? 1 : window.openSinnohTitle ? window.titleSpeed : window.openSinnohApp ? window.openingSpeed : 1) ?? 1;
    // One clock for both, never backwards: a frame's time is a little before the calls made in it.
    const at = (t: number) => {
      if (t > real) {
        shown += (t - real) * speed();
        real = t;
      }
      return shown;
    };
    performance.now = () => at(now());
    window.requestAnimationFrame = (f) =>
      frame((t) => {
        const app = window.openSinnohApp;
        // A game that opens without a message is not kept fast (the fixture's opening takes 70 ticks).
        if (window.openingSpeed !== undefined && app && !window.openSinnohTitle && (app.ticks > 150 || app.game.scripts.view().message?.waitingForInput)) window.openingSpeed = 1;
        f(at(t));
      });
  });
}

/**
 * Runs the title (its scene, menus, setup and intro) `FAST` times faster than real time: the same ticks in the same
 * order, only the page's clock runs faster. The field keeps real time: a held direction there must stop on its tile.
 * For specs about where the title leads, not how long it takes.
 */
export async function fastTitle(page: Page): Promise<void> {
  await page.addInitScript((fast) => void (window.titleSpeed ??= fast), FAST);
  await fastClock(page);
}

/** Runs a new game's opening as fast, until its first message waits for A: 2 s of a spec that only wants the field. */
export async function fastOpening(page: Page): Promise<void> {
  await page.addInitScript((fast) => void (window.openingSpeed ??= fast), FAST);
  await fastClock(page);
}

/** Has the field's fast-forward run at 8x (`fastForward`): before the page loads. */
export async function setFastSpeed(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('lantern-nds:speed', '8'));
}

/** The speed while fast-forward runs: on the HUD's button, or without one (a keyboard or gamepad) on the mark in its place. */
export const speedShown = (page: Page) => page.locator('.hud-speed:visible');

/** Runs `f` with the field fast-forwarded (the app's own latch, at the speed `setFastSpeed` set): for a scene a spec only waits for. */
export async function fastForward<T>(page: Page, f: () => Promise<T>): Promise<T> {
  await page.keyboard.press('Backquote');
  await expect(speedShown(page)).toHaveText('8x');
  const result = await f();
  await page.keyboard.press('Backquote');
  await expect(speedShown(page)).toHaveCount(0);
  return result;
}

/** Holds a direction for `n` ticks of the field, or until a battle starts: as far on a busy machine as on a quick one. */
export async function walk(page: Page, code: string, n: number): Promise<void> {
  const from = await page.evaluate(() => window.openSinnohApp!.ticks);
  await page.keyboard.down(code);
  await page.waitForFunction((to) => window.openSinnohApp!.ticks >= to || window.openSinnohApp!.game.inBattle(), from + n);
  await page.keyboard.up(code);
}

/**
 * Runs `f` with the title in real time: to look at one moment of its scene, or to tap something it redraws as it moves
 * (a tap waits for an element that stands still for two frames). Nothing changes without `fastTitle`.
 */
export async function inRealTime<T>(page: Page, f: () => Promise<T>): Promise<T> {
  const set = (speed: number | undefined) =>
    page.evaluate((s) => {
      const before = window.titleSpeed;
      if (before !== undefined && s !== undefined) window.titleSpeed = s;
      return before;
    }, speed);
  const fast = await set(1);
  try {
    return await f();
  } finally {
    await set(fast);
  }
}

export class TitleScreens {
  constructor(
    readonly page: Page,
    readonly touch: boolean,
    /** The app's words: the browser's (English, playwright.config.ts) until a game is stored. */
    readonly words: Strings = strings('en'),
  ) {}

  /** The open DS screen (setup or the intro). */
  flow(name: 'Setup' | 'New game'): Locator {
    return this.page.getByRole('dialog', { name: name === 'Setup' ? this.words.title.setup : this.words.title.newGameHeading.tab });
  }

  /** A on the waiting message box or text block (a tap on the phone), else a tick, until `done`. */
  async advance(flow: Locator, done: () => Promise<boolean>, max = 900): Promise<void> {
    for (let i = 0; i < max; i++) {
      const box = flow.locator('.msg-box.waiting, .intro-block[role="button"]');
      // Before `done`: a waiting page stands still, so `done` sees every page before the A that turns it.
      const waiting = await box.isVisible();
      if (await done()) return;
      if (waiting) {
        const previous = await box.allTextContents();
        // A bounded tap: an unbounded one on a box that goes first waits for it until the test times out.
        if (this.touch) await box.tap({ timeout: 5_000 }).catch(() => undefined);
        else await press(this.page, 'KeyZ');
        // One A per page: the tap's click can land frames later on a loaded machine.
        // A fast render can pass through the gap to the next waiting page between polls.
        await expect.poll(() => box.allTextContents(), { timeout: 15_000, intervals: [20, 50, 100] }).not.toEqual(previous);
      } else await ticks(this.page, 2);
    }
    throw new Error('the title screen did not get there');
  }

  /** Advances to the next choice window; returns its entries. */
  async menu(flow: Locator): Promise<string[]> {
    const entries = flow.locator('.intro-menu [data-tap^="menu:"]');
    await this.advance(flow, async () => (await entries.count()) > 0);
    return entries.allInnerTexts().then((t) => t.map((s) => s.trim()));
  }

  /** Picks entry `i` of the open choice window: down `i` times and A, or a tap. */
  async choose(flow: Locator, i: number): Promise<void> {
    const entry = flow.locator(`.intro-menu [data-tap="menu:${i}"]`);
    if (this.touch) await entry.tap();
    else {
      for (let n = await this.cursor(flow); n < i; n++) await press(this.page, 'ArrowDown');
      await expect(entry).toHaveAttribute('aria-current', 'true');
      await press(this.page, 'KeyZ');
    }
    await expect(entry).toHaveCount(0);
  }

  private async cursor(flow: Locator): Promise<number> {
    const id = await flow.locator('.intro-menu [aria-current="true"]').getAttribute('data-tap');
    return Number(id!.slice(5));
  }

  /** Opens the Poké Ball: A on desktop (the keyboard's way in), its button on the phone. */
  async openBall(flow: Locator): Promise<void> {
    const ball = flow.locator('.intro-ball');
    await this.advance(flow, () => ball.isVisible());
    // Its messages first (a tap on the button does not turn their pages), then the button. The button stays through
    // the ball's opening and goes at its flash: taps are bounded, as one started just then would wait for the
    // button until the test timed out (the phone run's 5-minute hang).
    for (let i = 0; i < 60 && (await ball.isVisible()); i++) {
      const box = flow.locator('.msg-box.waiting');
      if (!this.touch) await press(this.page, 'KeyZ');
      else if (await box.isVisible()) await box.tap({ timeout: 5_000 }).catch(() => undefined);
      else await inRealTime(this.page, () => ball.tap({ timeout: 5_000 }).catch(() => undefined));
      await ticks(this.page, 4);
    }
    await expect(ball).toHaveCount(0);
  }

  /** The boy or the girl: right and A on desktop, two taps on the phone. */
  async gender(flow: Locator, gender: 'boy' | 'girl'): Promise<void> {
    const avatars = flow.locator('.intro-avatar');
    // Rowan's question first: until it is read the figures take a tap, and show no pick.
    await this.advance(flow, async () => (await flow.locator('.intro-avatar[aria-pressed]').count()) === 2);
    const pick = flow.locator(`.intro-avatar[data-tap="${gender}"]`);
    if (this.touch)
      await inRealTime(this.page, async () => {
        if ((await pick.getAttribute('aria-pressed')) !== 'true') await pick.tap();
        await expect(pick).toHaveAttribute('aria-pressed', 'true');
        await pick.tap();
      });
    else {
      if ((await pick.getAttribute('aria-pressed')) !== 'true') await press(this.page, 'ArrowRight');
      await expect(pick).toHaveAttribute('aria-pressed', 'true');
      await press(this.page, 'KeyZ');
    }
    await expect(avatars).toHaveCount(0);
  }

  /** Enters a name on the naming keyboard: typed on desktop, key by key on the phone (`taps`). */
  async name(flow: Locator, text: string, taps: string[]): Promise<void> {
    const naming = flow.locator('[data-screen="naming"]');
    await this.advance(flow, () => naming.isVisible());
    if (this.touch) for (const t of [...taps, 'ok']) await naming.locator(`[data-tap="${t}"]`).click();
    else {
      await this.page.keyboard.type(text);
      // Japanese types full-width letters.
      if (text) await expect.poll(async () => (await naming.locator('.naming-cell').first().innerText()).normalize('NFKC')).toContain(text[0]!);
      await this.page.keyboard.press('Enter');
    }
    await expect(naming).toHaveCount(0);
  }
}
