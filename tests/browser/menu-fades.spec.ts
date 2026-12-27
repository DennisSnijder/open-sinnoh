/**
 * How one menu screen gives way to the next (packages/app/src/ui/screen-change.ts), on the fixture pack, desktop and phone:
 * full screens through black, the start menu with its dimming, the Pokétch. The page's own animations are held and stepped
 * by hand here, so every phase is looked at, however slow the machine: nothing waits for them, a press in any phase counts,
 * the next change starts from what is on screen, and nothing is left on the page or running afterwards.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Button } from '@opensinnoh/core';
import { skipSetup } from './intro.ts';

const TICK = 1000 / 30;

declare global {
  interface Window {
    /** Every animation a script started that has not ended, held. */
    moving: Set<Animation>;
  }
}

/** The fixture's game on its idle field, on the bridge; every script's animation stands still until `step`. */
async function toField(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.moving = new Set();
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const a = animate.apply(this, args);
      if (a.effect!.getTiming().iterations === Infinity) return a;
      a.pause();
      window.moving.add(a);
      const cancel = a.cancel.bind(a);
      a.cancel = () => (window.moving.delete(a), cancel());
      return a;
    };
  });
  await skipSetup(page);
  await page.goto('/?packs=fixture&replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  await page.evaluate(() => {
    const g = window.openSinnohGame!;
    // Idle for a while: the story's first words come a few ticks after the field.
    for (let i = 0, idle = 0; i < 600 && idle < 30; i++) {
      idle = window.openSinnohApp!.game.canSave() && !g.snapshot().scriptRunning ? idle + 1 : 0;
      if (g.snapshot().view.message?.waitingForInput) {
        g.press('a');
        g.advance(1);
        g.release('a');
      }
      g.advance(1);
    }
    const watch = 'fixture:POKETCH_APPID_DIGITALWATCH' as never;
    Object.assign(window.openSinnohApp!.game.state.poketch, { enabled: true, apps: [watch], current: watch });
  });
  await drawn(page);
  return errors;
}

const drawn = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** One press, a tick long; the open app after it. The animations do not move meanwhile. */
async function press(page: Page, button: Button): Promise<string | null> {
  await page.evaluate((b) => {
    const g = window.openSinnohGame!;
    g.press(b);
    g.advance(1);
    g.release(b);
    g.advance(1);
  }, button);
  await drawn(page);
  return page.evaluate(() => window.openSinnohApp!.game.app()?.app ?? null);
}

/** Moves every held animation on by `ticks` (a hair more: a step is taken at its edge); one that reaches its end finishes, as on its own. */
async function step(page: Page, ticks: number): Promise<void> {
  await page.evaluate((ms) => {
    for (const a of [...window.moving]) {
      const end = Number(a.effect!.getComputedTiming().endTime);
      const at = Number(a.currentTime) + ms * a.playbackRate;
      if (at < end) a.currentTime = at;
      else {
        window.moving.delete(a);
        a.finish();
      }
    }
  }, ticks * TICK + 0.01);
  await drawn(page);
}

interface Seen {
  /** How black the view is, 0 to 1. */
  black: number;
  /** The screen that shows under it, and how far in it stands. */
  screen: string | null;
  shown: number;
  /** The screens that are leaving. */
  leaving: string[];
}

/** What is on screen now. */
const seen = (page: Page): Promise<Seen> =>
  page.evaluate(() => {
    const round = (n: number) => Math.round(n * 100) / 100;
    const name = (host: Element | null) => ['start-menu', 'bag', 'mart'].find((n) => host?.querySelector(`.ui-screen:is(.${n}, .${n}-board)`)) ?? null;
    const shown = (host: Element) => Number(getComputedStyle(host).getPropertyValue('--ui-shown'));
    const host = document.querySelector<HTMLElement>('.ui-host')!;
    const curtain = document.querySelector<HTMLElement>('.ui-curtain')!;
    const leaving = [...document.querySelectorAll('.ui-was')];
    const top = getComputedStyle(host).opacity === '0' ? leaving.at(-1)! : host.hidden ? leaving.at(-1) ?? null : host;
    return { black: curtain.hidden ? 0 : round(Number(getComputedStyle(curtain).opacity)), screen: name(top), shown: top ? round(shown(top)) : 0, leaving: leaving.map((e) => name(e)!) };
  });

/** Nothing of a change is left: no screen that leaves, no black, no animation on the page or off it. */
async function atRest(page: Page): Promise<void> {
  expect((await seen(page)).leaving).toEqual([]);
  expect(await page.evaluate(() => ({ moving: window.moving.size, black: !document.querySelector<HTMLElement>('.ui-curtain')!.hidden }))).toEqual({ moving: 0, black: false });
}

test('the start menu comes and goes with its dimming, and turns back from where it stands', async ({ page }) => {
  const errors = await toField(page);
  expect(await press(page, 'x')).toBe('start-menu');
  // At once a first step of it: no frame without an answer, and none with the dimming alone.
  expect(await seen(page)).toEqual({ black: 0, screen: 'start-menu', shown: 0.25, leaving: [] });
  const dim = () => page.evaluate(() => [...document.querySelectorAll('.ui-scrim, .ui-window')].map((e) => Number(getComputedStyle(e).opacity)));
  expect(await dim()).toEqual([0.25, 0.25]);
  await step(page, 1);
  // The cursor moves while it comes: it goes on from there.
  await press(page, 'down');
  expect(await dim()).toEqual([0.5, 0.5]);
  await step(page, 3);
  await atRest(page);
  expect(await dim()).toEqual([1, 1]);

  expect(await press(page, 'b')).toBeNull();
  expect(await seen(page)).toEqual({ black: 0, screen: 'start-menu', shown: 0.75, leaving: ['start-menu'] });
  await step(page, 1);
  expect(await dim()).toEqual([0.5, 0.5]);
  // Opened again on its way out.
  expect(await press(page, 'x')).toBe('start-menu');
  expect(await seen(page)).toEqual({ black: 0, screen: 'start-menu', shown: 0.75, leaving: [] });
  // And closed again on its way in.
  expect(await press(page, 'b')).toBeNull();
  expect((await seen(page)).shown).toBe(0.5);
  await step(page, 4);
  await atRest(page);
  expect(await dim()).toEqual([]);
  expect(errors).toEqual([]);
});

/** Opens the start menu with the cursor on BAG, at rest. */
async function menuOnBag(page: Page): Promise<void> {
  await press(page, 'x');
  await step(page, 6);
  for (let i = 0; i < 8 && !(await page.locator('[data-entry="bag"].is-cursor').count()); i++) await press(page, 'down');
}

test('a full screen comes and goes through black', async ({ page }) => {
  const errors = await toField(page);
  await menuOnBag(page);
  expect(await press(page, 'a')).toBe('bag');
  // The menu stays until the black is whole: no empty field, no half-drawn bag.
  for (const black of [0, 0.33, 0.67]) {
    expect(await seen(page)).toEqual({ black, screen: 'start-menu', shown: 1, leaving: ['start-menu'] });
    await step(page, 1);
  }
  for (const black of [1, 0.67, 0.33, 0]) {
    expect(await seen(page)).toEqual({ black, screen: 'bag', shown: 1, leaving: [] });
    if (black) await step(page, 1);
  }
  await atRest(page);
  // Focus was in the new screen from the start, and what left could not be reached.
  expect(await page.evaluate(() => document.activeElement?.closest('[data-screen]')?.getAttribute('data-screen'))).toBe('bag');

  expect(await press(page, 'b')).toBe('start-menu');
  expect(await seen(page)).toEqual({ black: 0, screen: 'bag', shown: 1, leaving: ['bag'] });
  expect(await page.evaluate(() => { const was = document.querySelector<HTMLElement>('.ui-was')!; return { inert: was.inert, hidden: was.getAttribute('aria-hidden') }; })).toEqual({ inert: true, hidden: 'true' });
  await step(page, 4);
  // The start menu is all there under the black.
  expect(await seen(page)).toEqual({ black: 0.67, screen: 'start-menu', shown: 1, leaving: [] });
  await step(page, 2);
  await atRest(page);
  expect(errors).toEqual([]);
});

test('a press counts in every phase, and the next change starts from what is on screen', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await toField(page);
  await menuOnBag(page);
  // In and out of the bag with 0 to 7 ticks between the presses.
  for (let wait = 0; wait <= 7; wait++)
    for (const [button, app] of [['a', 'bag'], ['b', 'start-menu'], ['a', 'bag'], ['b', 'start-menu']] as const) {
      const before = await seen(page);
      expect(await press(page, button), `after ${wait} ticks`).toBe(app);
      const after = await seen(page);
      expect(after.black, `after ${wait} ticks: the black goes on from where it was`).toBe(before.black);
      expect(after.leaving.length).toBeLessThanOrEqual(1);
      if (before.black < 1) expect(after.screen, `after ${wait} ticks: the same screen under it`).toBe(before.screen);
      expect(await page.evaluate(() => window.moving.size), 'one black, and what hides the new screen under it').toBeLessThanOrEqual(2);
      await step(page, wait);
    }
  // Straight through to the field.
  await press(page, 'a');
  await step(page, 1);
  await press(page, 'b');
  expect(await press(page, 'b')).toBeNull();
  await step(page, 8);
  await atRest(page);
  expect(await seen(page)).toEqual({ black: 0, screen: null, shown: 0, leaving: [] });
  expect(errors).toEqual([]);
});

test('a turned phone or a resized window drops what was laid out for the last size', async ({ page }) => {
  const errors = await toField(page);
  await menuOnBag(page);
  await press(page, 'a');
  await step(page, 1);
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize(width < height ? { width: height, height: width } : { width: 1000, height: 700 });
  await expect.poll(() => seen(page)).toEqual({ black: 1, screen: 'bag', shown: 1, leaving: [] });
  // The black reaches the edges of the page, and gives it nothing to scroll.
  expect(await page.evaluate(() => { const r = document.querySelector('.ui-curtain')!.getBoundingClientRect(); return r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight && document.documentElement.scrollHeight <= innerHeight; })).toBe(true);
  await step(page, 3);
  await atRest(page);
  expect(errors).toEqual([]);
});

test("the mart's message stands while its menu comes and goes; the list follows by a fade", async ({ page }, info) => {
  const errors = await toField(page);
  await page.evaluate(async () => {
    const g = window.openSinnohGame!;
    const state = g.snapshot().state;
    state.player = { ...state.player, zone: 'fixture:SHOP' as typeof state.player.zone, x: 16, z: 14, y: 0, facing: 'up' };
    state.objects = [];
    state.follower = null;
    await g.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state }), 'arrival');
    g.advance(120);
  });
  await drawn(page);
  await press(page, 'a');
  await page.evaluate(() => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 400 && window.openSinnohApp!.game.app()?.app !== 'mart'; i++) g.advance(1);
  });
  await drawn(page);
  /** How much of each shows. */
  const parts = () => page.evaluate(() => Object.fromEntries(['.msg-box', 'section.mart-menu'].map((part) => {
    const e = document.querySelector(`.ui-mart ${part}`);
    let opacity = e ? 1 : 0;
    for (let n: Element | null = e; n; n = n.parentElement) opacity *= getComputedStyle(n).visibility === 'hidden' ? 0 : Number(getComputedStyle(n).opacity);
    return [part, opacity];
  })));
  expect(await parts()).toEqual({ '.msg-box': 1, 'section.mart-menu': 0.25 });
  await step(page, 4);
  expect(await parts()).toEqual({ '.msg-box': 1, 'section.mart-menu': 1 });
  await atRest(page);

  // BUY and back: at a desk one window goes as the other comes, on a phone (the list is its whole screen) through black.
  const phone = info.project.name === 'phone';
  const mode = () => page.evaluate(() => (window.openSinnohApp!.game.app() as { mode?: string } | null)?.mode);
  for (const [button, to] of [['a', 'buy'], ['b', 'menu']] as const) {
    await press(page, button);
    expect(await mode()).toBe(to);
    expect(await seen(page)).toEqual({ black: 0, screen: 'mart', shown: phone ? 1 : 0.25, leaving: ['mart'] });
    await step(page, 1);
    expect(await seen(page)).toEqual({ black: phone ? 0.33 : 0, screen: 'mart', shown: phone ? 1 : 0.5, leaving: ['mart'] });
    await step(page, 6);
    await atRest(page);
  }
  expect(errors).toEqual([]);
});

test('the Pokétch goes as it came', async ({ page }) => {
  const errors = await toField(page);
  const watch = page.locator('.poketch');
  const toggle = async () => {
    await page.evaluate(() => window.openSinnohApp!.ui.togglePoketch());
    await drawn(page);
  };
  const opacity = () => watch.evaluate((e: HTMLElement) => (e.hidden ? 0 : Number(getComputedStyle(e).opacity)));
  await toggle();
  expect(await opacity()).toBe(0.25);
  await step(page, 4);
  expect(await opacity()).toBe(1);
  await toggle();
  expect(await opacity()).toBe(0.75);
  // It takes nothing on its way out.
  expect(await watch.evaluate((e: HTMLElement) => e.inert)).toBe(true);
  await step(page, 1);
  await toggle();
  expect(await opacity()).toBe(0.75);
  await toggle();
  await step(page, 4);
  await expect(watch).toBeHidden();
  await atRest(page);
  expect(errors).toEqual([]);
});

test('with reduced motion one screen follows the other at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await toField(page);
  for (const [button, app] of [['x', 'start-menu'], ['b', null], ['x', 'start-menu']] as const) {
    expect(await press(page, button)).toBe(app);
    expect(await seen(page)).toEqual({ black: 0, screen: app, shown: app ? 1 : 0, leaving: [] });
  }
  for (let i = 0; i < 8 && !(await page.locator('[data-entry="bag"].is-cursor').count()); i++) await press(page, 'down');
  await press(page, 'a');
  expect(await seen(page)).toEqual({ black: 0, screen: 'bag', shown: 1, leaving: [] });
  await atRest(page);
  expect(errors).toEqual([]);
});

test('a new screen is measured, then set: nothing asks for the layout again once its tap areas are set', async ({ page }) => {
  await page.addInitScript(() => {
    const again: string[] = [];
    const seen = ((window as { measured?: { screens: number; again: string[] } }).measured = { screens: 0, again });
    let set = false;
    const { setProperty } = CSSStyleDeclaration.prototype;
    CSSStyleDeclaration.prototype.setProperty = function (name, ...rest) {
      // Until the frame is drawn: what the frame's promises do counts too.
      if (name === '--hit-l' && !set) {
        set = true;
        seen.screens++;
        setTimeout(() => (set = false));
      }
      setProperty.call(this, name, ...rest);
    };
    const note = (what: string) => set && again.push(`${what} ${new Error().stack!.split('\n')[3]!.trim()}`);
    for (const [proto, names] of [[HTMLElement.prototype, ['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft']], [Element.prototype, ['clientWidth', 'clientHeight', 'scrollTop', 'scrollHeight']]] as const)
      for (const name of names) {
        const { get, set: put } = Object.getOwnPropertyDescriptor(proto, name)!;
        Object.defineProperty(proto, name, { configurable: true, get() { note(name); return get!.call(this); }, ...(put ? { set(v) { put.call(this, v); } } : {}) });
      }
    for (const [proto, name] of [[Element.prototype, 'getBoundingClientRect'], [Element.prototype, 'getClientRects'], [HTMLElement.prototype, 'focus']] as const) {
      const was = (proto as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!;
      (proto as unknown as Record<string, unknown>)[name] = function (...args: unknown[]) {
        note(name);
        return was.apply(this, args);
      };
    }
  });
  const errors = await toField(page);
  expect(await press(page, 'x')).toBe('start-menu');
  await step(page, 4);
  await press(page, 'down');
  await press(page, 'a');
  await step(page, 6);
  const { screens, again } = await page.evaluate(() => (window as { measured?: { screens: number; again: string[] } }).measured!);
  expect(screens).toBeGreaterThan(0);
  expect(again).toEqual([]);
  expect(errors).toEqual([]);
});
