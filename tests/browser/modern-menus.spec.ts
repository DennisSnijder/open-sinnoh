/**
 * The Modern menus on the fixture pack, desktop and phone: MENUS (Options › DEVICE) defaults to Original and draws the
 * original screens; Modern draws the party and the bag in the design system, from the same app views, with the same
 * taps and cursor. The screen fills the room, targets are big enough, and `?replay` keeps the original drawing.
 * Screenshots go to test-artifacts/modern-menus.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readPackFolder, type Id, type Pokemon } from '@opensinnoh/core';
import { setupPokemon, type GameState, type PartyView } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { tabKey } from './engine.ts';
import { fastOpening, skipSetup } from './intro.ts';
import { screenProblems } from './fit.ts';
import { settle } from './settle.ts';

const SHOTS = 'test-artifacts/modern-menus';
const fixtureRoot = join(import.meta.dirname, '../../packs/fixture');
const registries = loadGamePacks([readPackFolder((p) => (existsSync(join(fixtureRoot, p)) ? readFileSync(join(fixtureRoot, p), 'utf8') : undefined), 'packs/fixture')]).registries;

const party = (page: Page) => page.locator('[data-screen="party"]');
const bag = (page: Page) => page.locator('[data-screen="bag"]');
const menu = (page: Page) => page.locator('[data-screen="start-menu"]');
const app = (page: Page) => page.evaluate(() => window.openSinnohApp!.game.app());

/**
 * The game on its idle field, with a party and items (wall clock: `?replay` keeps the original menus).
 * `byTouch`: no key pressed, so the touch controls stay on.
 */
async function toField(page: Page, query = '', byTouch = false): Promise<void> {
  if (!query.includes('replay')) await fastOpening(page);
  await page.goto(`/?packs=fixture${query}`);
  if (query.includes('replay')) {
    // The bridge: no wall clock, so the intro's message is played through by hand.
    await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
    await page.evaluate(() => {
      const g = window.openSinnohGame!;
      for (let i = 0; i < 600 && !(window.openSinnohApp!.game.canSave() && !g.snapshot().scriptRunning); i++) {
        if (g.snapshot().view.message?.waitingForInput) {
          g.press('a');
          g.advance(1);
          g.release('a');
        }
        g.advance(1);
      }
    });
  } else {
    await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });
    if (byTouch) await page.locator('[data-button="a"]').first().tap();
    else await page.keyboard.press('KeyZ');
    await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
  }
  const state = await page.evaluate(() => window.openSinnohApp!.game.state);
  const team: Pokemon[] = (
    [
      ['SPECIES_EMBERKIT', 7],
      ['SPECIES_SKYLET', 4],
      ['SPECIES_DRIPLING', 5],
    ] as const
  ).map(([sp, level], i) => setupPokemon(state as GameState, registries, i, `fixture:${sp}` as Id, level));
  team[1]!.status = 'poison';
  team[2]!.hp = 1;
  team[2]!.heldItem = 'fixture:ITEM_TONIC' as Id;
  await page.evaluate((team) => {
    const s = window.openSinnohApp!.game.state;
    s.party.push(...team);
    Object.assign(s.bag, { items: [{ item: 'fixture:ITEM_LAMP_OIL', count: 3 }], medicine: [{ item: 'fixture:ITEM_TONIC', count: 2 }] });
  }, team);
}

/** Taps or clicks with the phone's finger. */
const press = (page: Page, target: Locator, touch: boolean) => (touch ? target.tap() : target.click());

/** The start menu's entry, from the field. */
async function open(page: Page, entry: 'pokemon' | 'bag' | 'options' | 'pokedex', touch: boolean): Promise<void> {
  await press(page, page.getByRole('button', { name: 'Start menu', exact: true }), touch);
  await press(page, menu(page).locator(`[data-entry="${entry}"]`), touch);
}

/** Leaves the open app and the start menu for the field. */
async function close(page: Page, byTouch = false): Promise<void> {
  await expect(async () => {
    if (byTouch) await page.locator('[data-button="b"]').first().tap();
    else await page.keyboard.press('Escape');
    await expect(page.locator('[data-screen]')).toHaveCount(0, { timeout: 500 });
  }).toPass();
}

async function setStyle(page: Page, value: 'ORIGINAL' | 'MODERN', touch: boolean): Promise<void> {
  await open(page, 'options', touch);
  const board = page.locator('[data-screen="options"]');
  await expect(async () => {
    await press(page, board.locator('[role="tab"][data-section="device"]'), touch);
    await expect(board.locator('[role="tab"][data-section="device"]')).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
  }).toPass();
  await press(page, board.locator('[data-setting="menuStyle"]').getByRole('button', { name: value }), touch);
  await close(page);
}

/**
 * One full-bleed screen: nothing past the room, no sideways scroll, every target big enough, nothing under the app's
 * corner buttons, no line of text cut without an ellipsis; the field shows, dimmed, unless a phone's face covers it
 * or it is the PC's (its script fades the field out).
 */
async function fitsModern(page: Page, min: number): Promise<void> {
  const r = await page.evaluate((min) => {
    const root = document.querySelector<HTMLElement>('.mm')!;
    const box = root.getBoundingClientRect();
    const shown = (e: HTMLElement) => e.checkVisibility({ visibilityProperty: true });
    const stops = [...root.querySelectorAll<HTMLElement>('[data-tap]')].filter(shown);
    const lines = [...root.querySelectorAll<HTMLElement>('.lab, .os-num, .mm-desc, .t')].filter(shown);
    const corner = [...document.querySelectorAll<HTMLElement>('.ui-hud button')].filter(shown).map((e) => e.getBoundingClientRect());
    const under = (e: HTMLElement) => {
      const b = e.getBoundingClientRect();
      return corner.some((c) => b.left < c.right && b.right > c.left && b.top < c.bottom && b.bottom > c.top);
    };
    const name = (e: HTMLElement) => e.dataset.tap ?? e.textContent;
    const alpha = getComputedStyle(document.querySelector('.ui-scrim')!).backgroundColor.match(/\/ ([\d.]+)\)/);
    return {
      scroll: document.scrollingElement!.scrollWidth - innerWidth,
      out: stops.filter((e) => { const b = e.getBoundingClientRect(); return !e.closest('[data-scrolls], .os-rail') && (b.right > box.right + 0.5 || b.bottom > box.bottom + 0.5); }).map(name),
      small: stops.filter((e) => e.getBoundingClientRect().height + 0.5 < min).map(name),
      under: [...stops, ...lines].filter(under).map(name),
      cut: lines.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).textOverflow !== 'ellipsis').map(name),
      veil: !!alpha && Number(alpha[1]) < 1,
    };
  }, min);
  expect(r).toEqual({ scroll: 0, out: [], small: [], under: [], cut: [], veil: await page.locator('.mm:not(.mm-pc):is([data-layout="desk"], [data-layout="tall"])').count() > 0 });
}

/**
 * What is wrong with the detail beside a list: a word or a number of its facts on two lines, or the plate over the facts
 * (tried with two lines more on it: a status, and the place in a Battle Frontier's team).
 */
const detailProblems = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const more = ['FIRST', 'FIRST'].map((text) => Object.assign(document.createElement('p'), { className: 'mm-note', textContent: text }));
    document.querySelector('.mm-plate')?.append(...more);
    const word = document.createRange();
    for (const e of document.querySelectorAll('.mm-right .mm-kv :is(dt, dd)')) {
      const texts = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let t = texts.nextNode() as Text | null; t; t = texts.nextNode() as Text | null) {
        for (const m of t.data.matchAll(/\S+/g)) {
          word.setStart(t, m.index);
          word.setEnd(t, m.index + m[0].length);
          if (new Set([...word.getClientRects()].map((r) => Math.round(r.top))).size > 1) out.push(m[0]);
        }
      }
    }
    const info = document.querySelector('.mm-info')?.getBoundingClientRect();
    for (const e of info ? document.querySelectorAll('.mm-plate > *') : []) {
      const b = e.getBoundingClientRect();
      if (b.bottom > info!.top + 0.5 && b.top < info!.bottom && b.right > info!.left && b.left < info!.right) out.push(`over the facts: ${e.className}`);
    }
    more.forEach((e) => e.remove());
    return out;
  });

test('MENUS: Original by default, Modern from Options, kept across a reload, and replays stay original', async ({ page }, info) => {
  test.setTimeout(180_000);
  const touch = info.project.name === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await skipSetup(page);
  await toField(page);

  await open(page, 'pokemon', touch);
  await expect(party(page).locator('.party-slot[data-species]')).toHaveCount(3);
  await expect(page.locator('.mm')).toHaveCount(0);
  await close(page);
  await open(page, 'bag', touch);
  await expect(bag(page).locator('.item-row').first()).toBeVisible();
  await expect(page.locator('.mm')).toHaveCount(0);
  await close(page);
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:menu-style'))).toBeNull();

  await setStyle(page, 'MODERN', touch);
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:menu-style'))).toBe('modern');
  await open(page, 'pokemon', touch);
  await expect(party(page).locator('.mm-slot[data-species]')).toHaveCount(3);
  await expect(page.locator('.party-slot')).toHaveCount(0);
  await close(page);

  await toField(page);
  await open(page, 'pokemon', touch);
  await expect(party(page)).toHaveClass(/mm-party/);
  await close(page);
  // The save holds nothing of it.
  expect(JSON.stringify(await page.evaluate(() => window.openSinnohApp!.game.state))).not.toContain('modern');

  await toField(page, '&replay');
  await page.evaluate(() => {
    window.openSinnohGame!.press('x');
    window.openSinnohGame!.advance(2);
    window.openSinnohGame!.release('x');
    window.openSinnohGame!.advance(2);
  });
  await expect(menu(page)).toBeVisible();
  await menu(page).locator('[data-entry="pokemon"]').click();
  await page.evaluate(() => window.openSinnohGame!.advance(2));
  await expect(party(page).locator('.party-slot[data-species]')).toHaveCount(3);
  await expect(page.locator('.mm')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** The sizes a menu is laid out for (modern.ts menuLayout), by project; the phone's with its touch controls on. */
const SIZES: Record<string, [string, number, number][]> = {
  desktop: [['desk', 1920, 1080], ['desk', 1440, 900], ['desk', 1280, 720], ['desk', 1000, 700], ['tall', 900, 640]],
  phone: [['phone', 390, 844], ['phone', 375, 667], ['side', 844, 390], ['side', 740, 360], ['tall', 820, 1180]],
};

test('the Modern menus fit every size: a full party, long names, the corner buttons clear', async ({ page }, info) => {
  test.setTimeout(240_000);
  const project = info.project.name;
  const touch = project === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await skipSetup(page);
  await toField(page, '', touch);
  // Three digits in every stat.
  const grown = setupPokemon((await page.evaluate(() => window.openSinnohApp!.game.state)) as GameState, registries, 0, 'fixture:SPECIES_EMBERKIT' as Id, 90);
  await page.evaluate((grown) => {
    const s = window.openSinnohApp!.game.state;
    s.party[0] = grown;
    while (s.party.length < 6) s.party.push(structuredClone(s.party[s.party.length % 3]!));
    s.party[1]!.nickname = 'WWWWWWWWWW';
    const orb = [...window.openSinnohApp!.game.registries.items.values()][0]!;
    s.party[0]!.heldItem = orb.id;
    orb.name = 'DeepSeaScale';
    s.pokedex.obtained = true;
    s.pokedex.seen.push('fixture:SPECIES_EMBERKIT' as never, 'fixture:SPECIES_SKYLET' as never);
    s.pokedex.caught.push('fixture:SPECIES_SKYLET' as never);
  }, grown);
  // Not the screen before, which stays a moment under the black.
  const root = page.locator('.mm[data-screen]');
  const sizes = async (name: string, check?: (layout: string) => Promise<void>) => {
    for (const [layout, width, height] of SIZES[project]!) {
      await page.setViewportSize({ width, height });
      await expect(root).toHaveAttribute('data-layout', layout);
      await settle(page);
      await test.step(`${name} ${width}x${height}`, async () => {
        await fitsModern(page, touch ? 44 : 36);
        await check?.(layout);
      });
      await page.screenshot({ path: `${SHOTS}/${project}-${name}-${width}x${height}.png` });
    }
  };
  await open(page, 'pokemon', touch);
  if (touch) await expect(page.locator('.ui-layer')).toHaveAttribute('data-controls', 'strip');
  // All six rows are in view, whole, without scrolling; Emberkit's name is never cut.
  await sizes('party', async () => {
    const r = await root.locator('.mm-party-list').evaluate((l) => {
      const box = l.getBoundingClientRect();
      const name = l.querySelector('.lab')!;
      return { rows: [...l.children].filter((e) => { const b = e.getBoundingClientRect(); return b.top >= box.top - 1 && b.bottom <= box.bottom + 1; }).length, faded: l.matches('.more-up, .more-down'), whole: name.scrollWidth <= name.clientWidth + 1 };
    });
    expect(r).toEqual({ rows: 6, faded: false, whole: true });
    expect(await detailProblems(page)).toEqual([]);
  });
  await press(page, root.locator('.mm-slot').first(), touch);
  await sizes('party-actions', async () => {
    // Every action is in view, or its region fades where they go on.
    const last = root.locator('.mm-prompt .os-item').last();
    if (!(await root.locator('.more-down:has(.mm-prompt), .mm-prompt .more-down').count())) await expect(last).toBeInViewport({ ratio: 1 });
  });
  await press(page, root.locator('.mm-prompt .os-item').first(), touch);
  await sizes('summary', async (layout) => {
    await expect(root.locator('.mm-sect')).toHaveCount(['desk', 'tall'].includes(layout) ? 5 : 0);
    if (['desk', 'tall'].includes(layout)) return;
    // The Pokémon's facts neither scroll nor fade when they fit, and nothing around its picture cuts it as it moves.
    const r = await root.locator('.mm-stage').evaluate((stage, layout) => {
      const plate = stage.querySelector('.mm-plate')!;
      const box = stage.parentElement!.getBoundingClientRect();
      const above = Math.max(...[...stage.querySelectorAll('.mm-pic, .mm-monsteps')].map((e) => e.getBoundingClientRect().bottom));
      const own = plate.getBoundingClientRect();
      const last = plate.lastElementChild!.getBoundingClientRect();
      const cuts = [];
      for (let e = stage.querySelector('canvas')!.parentElement!; !e.matches('.mm'); e = e.parentElement!) if (getComputedStyle(e).overflow !== 'visible') cuts.push(e.className);
      return { faded: stage.parentElement!.matches('.more-up, .more-down') || !!stage.querySelector('.more-up, .more-down'), fits: last.bottom <= own.bottom + 0.5 && own.bottom <= box.bottom + 0.5, clear: layout === 'phone' || own.top >= above, cuts };
    }, layout);
    expect(r).toEqual({ faded: false, fits: true, clear: true, cuts: [] });
  });
  // A page that goes on under a short phone's controls fades there.
  if (touch) {
    await page.setViewportSize({ width: 375, height: 667 });
    await expect(root.locator('.mm-page.more-down')).toHaveCount(1);
    // The narrowest phone keeps a long item name whole.
    await page.setViewportSize({ width: 360, height: 640 });
    await settle(page);
    expect(await root.locator('.mm-helditem dd').evaluate((dd) => {
      const text = document.createRange();
      text.selectNodeContents(dd);
      return { name: dd.textContent, lines: new Set([...text.getClientRects()].map((r) => Math.round(r.top))).size };
    })).toEqual({ name: 'DeepSeaScale', lines: 1 });
  }
  await close(page, touch);
  await open(page, 'bag', touch);
  await sizes('bag');
  await close(page, touch);
  await open(page, 'pokedex', touch);
  await sizes('dex', async () => {
    // As with a Sinnoh Pokédex filled in.
    await root.locator('.mm-dexcounts dd').evaluateAll((all) => all.forEach((dd) => (dd.textContent = '210')));
    expect(await detailProblems(page)).toEqual([]);
  });
  await close(page, touch);
  expect(errors).toEqual([]);
});

/** The notch and the home indicator (CSS px) of the views above, and the sizes they are tried at. */
const NOTCHED = [
  ['phone', 402, 874, { top: 62, right: 0, bottom: 34, left: 0 }],
  ['side', 874, 402, { top: 0, right: 62, bottom: 21, left: 62 }],
  ['tall', 820, 1180, { top: 24, right: 0, bottom: 20, left: 0 }],
] as const;

test('the Modern menus make room for a notch once, with and without the touch controls', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'views with a notch');
  test.setTimeout(240_000);
  await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await skipSetup(page);
  await toField(page, '', true);
  await page.evaluate(() => {
    const s = window.openSinnohApp!.game.state;
    while (s.party.length < 6) s.party.push(structuredClone(s.party[s.party.length % 3]!));
    s.boxes[0]!.slots[0] = structuredClone(s.party[0]!);
  });
  const root = page.locator('.mm[data-screen]');
  /** The bars' and the sheet's heights, the bands of colour around their words, and what lies in the notch's or the indicator's room. */
  const measure = (safe: { top: number; right: number; bottom: number; left: number }) =>
    root.evaluate((mm, safe) => {
      const box = (selector: string) => mm.querySelector(selector)?.getBoundingClientRect();
      const heights = ['.os-tab', '.os-foot'].map((s) => Math.round(box(s)!.height));
      const sheet = box('.mm-sheet');
      const under = sheet ? Math.round(sheet.bottom - Math.max(...[...mm.querySelectorAll('.mm-sheet .os-item')].map((e) => e.getBoundingClientRect().bottom))) : null;
      const out = [...mm.querySelectorAll<HTMLElement>('[data-tap], .lab, .t')].filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[data-scrolls], .os-rail')).filter((e) => {
        const b = e.getBoundingClientRect();
        return b.top < safe.top - 0.5 || b.left < safe.left - 0.5 || b.right > innerWidth - safe.right + 0.5 || b.bottom > innerHeight - safe.bottom + 0.5;
      });
      return { heights, under, out: out.map((e) => e.dataset.tap ?? e.textContent) };
    }, safe);
  const check = async (name: string) => {
    for (const [layout, width, height, notch] of NOTCHED) {
      await page.setViewportSize({ width, height });
      await expect(root).toHaveAttribute('data-layout', layout);
      await test.step(`${name} ${width}x${height}`, async () => {
        const none = { top: 0, right: 0, bottom: 0, left: 0 };
        await page.evaluate((i) => window.openSinnohSafeArea!(i), none);
        await settle(page);
        const plain = await measure(none);
        await page.evaluate((i) => window.openSinnohSafeArea!(i), notch);
        await settle(page);
        const now = await measure(notch);
        expect(now.out).toEqual([]);
        // Upright the bars and the sheet are as high as without a notch; on its side the narrower room may only make them lower.
        if (layout === 'side') now.heights.forEach((h, i) => expect(h).toBeLessThanOrEqual(plain.heights[i]!));
        else expect(now).toEqual({ ...plain, out: [] });
        // All six are in view, whole.
        const rows = root.locator('.mm-party-list');
        if (await rows.count()) expect(await rows.evaluate((l) => l.scrollHeight - l.clientHeight), 'rows out of view').toBeLessThanOrEqual(1);
      });
      if (layout === 'phone') await page.screenshot({ path: `${SHOTS}/notch-${name}.png` });
    }
  };
  for (const controls of [true, false]) {
    const say = (name: string) => `${name}${controls ? '' : '-no-controls'}`;
    // A key puts the touch controls away, as a gamepad does; a finger brings them back, so without them the menus open by key.
    const start = async (entry: 'pokemon' | 'bag') => {
      await page.setViewportSize({ width: 402, height: 874 });
      if (controls) return open(page, entry, true);
      await page.keyboard.press('KeyC');
      await menu(page).locator(`[data-entry="${entry}"]`).evaluate((e: HTMLElement) => e.click());
    };
    const go = (selector: string) => root.locator(selector).first().evaluate((e: HTMLElement) => e.click());
    await start('pokemon');
    await expect(page.locator('.ui-layer')).toHaveAttribute('data-controls', controls ? 'strip' : 'none');
    await check(say('party'));
    await go('.mm-slot');
    await expect(root.locator('.mm-prompt')).toBeVisible();
    await check(say('party-actions'));
    await go('.mm-prompt .os-item');
    await expect(root).toHaveClass(/mm-sum/);
    await check(say('summary'));
    await close(page, controls);
    await start('bag');
    await check(say('bag'));
    await go('.mm-bagrow');
    await expect(root.locator('.mm-prompt')).toBeVisible();
    await check(say('bag-actions'));
    await close(page, controls);
    await page.evaluate(() => {
      const g = window.openSinnohApp!.game;
      g.scripts.start({ label: 'fixture:Common_PC' as never, zone: g.state.player.zone, source: 'test' });
    });
    await page.waitForFunction(() => window.openSinnohApp!.game.scripts.view().message?.waitingForInput === true);
    if (controls) await page.locator('[data-button="a"]').first().tap();
    else await page.keyboard.press('KeyZ');
    await expect(root).toHaveClass(/mm-pc/);
    await check(say('pc'));
    await close(page, controls);
    await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  }
});

test('the Modern party: the list, the detail that follows the cursor, actions, keys and taps', async ({ page }, info) => {
  test.setTimeout(120_000);
  const project = info.project.name;
  const touch = project === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await skipSetup(page);
  await toField(page);
  await open(page, 'pokemon', touch);
  const root = party(page);
  await expect(root.locator('.mm-slot')).toHaveCount(3);
  await expect(root.locator('.mm-slot').first()).toContainText('Emberkit');
  // The status is the ROM's picture, which this pack has not (modern-menus.rom.spec.ts checks it).
  await expect(root.locator('.mm-slot').nth(1).locator('.mm-status')).toHaveCount(0);
  await expect(root.locator('.mm-slot').nth(2).locator('.mm-held')).toHaveCount(1);
  await expect(root.locator('.mm-slot').first().locator('.os-hp')).toHaveAttribute('aria-label', /HP \d+ of \d+/);
  await expect(root.locator('.mm-slot-empty')).toHaveCount(3);
  await expect(root.locator('.os-tab')).toContainText('COMPANIONS');
  await settle(page);
  await fitsModern(page, touch ? 44 : 36);
  await page.screenshot({ path: `${SHOTS}/${project}-party.png` });

  // Keys: the game's 2-column cursor walks the list one stop at a time; left and right stay.
  await expect(root.locator('.os-item.is-cursor')).toBeFocused();
  const cursor = async () => ((await app(page)) as { cursor: number }).cursor;
  for (const [key, at] of [['ArrowDown', 1], ['ArrowDown', 2], ['ArrowDown', 6], ['ArrowUp', 2], ['ArrowUp', 1], ['ArrowUp', 0], ['ArrowRight', 0]] as const) {
    await page.keyboard.press(key);
    await expect.poll(cursor).toBe(at);
  }
  await page.keyboard.press('ArrowDown');
  await expect.poll(cursor).toBe(1);
  // At a desk the Pokémon under the cursor is on the stage, with its facts; a phone's rows are the whole screen.
  if (!touch) {
    await expect(root.locator('.mm-stage .mm-plate')).toContainText('Skylet');
    await expect(root.locator('.mm-info .mm-stats dd')).toHaveCount(5);
    await expect(root.locator('.mm-info .mm-factmove')).toHaveCount(await page.evaluate(() => window.openSinnohApp!.game.state.party[1]!.moves.length));
    // The facts stand together at the top: a tall window leaves its room under them, not between them.
    const facts = await root.locator('.mm-facts').evaluate((f) => [...f.children].map((e) => ({ own: e.getBoundingClientRect().height, needs: [...e.children].reduce((n, c) => Math.max(n, c.getBoundingClientRect().bottom), 0) - e.getBoundingClientRect().top })));
    for (const f of facts) expect(f.own - f.needs, JSON.stringify(facts)).toBeLessThan(16);
  } else await expect(root.locator('.mm-right')).toHaveCount(0);
  await expect(root.locator('.os-item.is-cursor')).toContainText('Skylet');

  // A: the action window; Tab stays in it, the list's row keeps the selection.
  await page.keyboard.press('KeyZ');
  const actions = root.locator('.mm-prompt');
  await expect(actions).toBeVisible();
  await expect(actions.locator('.os-item.is-cursor')).toBeFocused();
  await expect(root.locator('.mm-slot.is-selected')).toContainText('Skylet');
  await page.keyboard.press(tabKey(page));
  await expect(actions.locator(':focus')).toHaveCount(1);
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-party-actions.png` });
  await page.keyboard.press('KeyX');
  await expect(actions).toHaveCount(0);

  // A tap opens it for that member, as on the original screen; SWITCH marks the moving row.
  await press(page, root.locator('.mm-slot').first(), touch);
  await expect(actions).toBeVisible();
  const before = await page.evaluate(() => window.openSinnohApp!.game.state.party.map((m) => m.species));
  await press(page, actions.locator('.os-item', { hasText: /SWITCH|SWAP|ORDER|MOVE/ }).first(), touch);
  await expect(root.locator('.mm-slot.is-moving')).toHaveCount(1);
  await press(page, root.locator('.mm-slot').nth(2), touch);
  await expect.poll(() => page.evaluate(() => window.openSinnohApp!.game.state.party[0]!.species)).toBe(before[2]);

  // TAKE: the message waits as a cursor stop on a window's face, not on the rows and buttons under it.
  const word = (name: string) => registries.texts.get(`fixture:${name}` as Id)!.text;
  await press(page, root.locator('.mm-slot').first(), touch);
  await press(page, actions.locator('.os-item', { hasText: word('PartyMenu_Text_Item') }), touch);
  await press(page, actions.locator('.os-item', { hasText: word('PartyMenu_Text_ItemTake') }), touch);
  const message = root.locator('.mm-msg.is-cursor');
  await expect(message).toBeVisible();
  expect(await message.evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/^rgb\(/);
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-party-message.png` });
  // The first press may only finish the printing.
  await expect(async () => {
    await press(page, message, touch);
    await expect(message).toHaveCount(0, { timeout: 500 });
  }).toPass();

  // CANCEL, the footer's cursor stop: the ring shows, and A leaves.
  await expect(async () => {
    await page.keyboard.press('ArrowDown');
    expect(await cursor()).toBe(6);
  }).toPass();
  const cancel = root.locator('.os-foot .os-btn');
  await expect(cancel).toHaveClass(/is-cursor/);
  await expect(cancel).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('KeyZ');
  await expect(menu(page)).toBeVisible();
  expect(errors).toEqual([]);
});

/**
 * All a screen with a long list shows: its elements, the pictures drawn on its canvases, and where its list and stops stand. Not
 * how its cursor is drawn: by the style sheet, or on the list's own canvases once it has moved (cursor-steps.spec.ts compares those).
 */
const shown = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-screen]')!;
    const at = (e: Element) => Object.values(e.getBoundingClientRect().toJSON()).join();
    const own = (e: Element) => !e.closest('.cursor-layer');
    return {
      html: [root, ...root.querySelectorAll('*')].filter(own).map((e) => [e.tagName, ...[...e.attributes].filter((a) => a.name !== 'data-placed' && a.value).map((a) => `${a.name}=${a.name === 'class' ? a.value.split(' ').filter((c) => c !== 'cursor-drawn').sort().join(' ') : a.value}`).sort(), e.children.length ? '' : e.textContent].join(' ')),
      pictures: [...root.querySelectorAll('canvas')].filter(own).map((c) => (c.width ? c.toDataURL() : '')),
      places: [...root.querySelectorAll('[data-tap], .os-ico')].map(at),
      scroll: root.querySelector('[data-long-list]')!.scrollTop,
      focus: (document.activeElement as HTMLElement).dataset.tap,
    };
  });

for (const style of ['original', 'modern'] as const) {
  test(`a cursor step in a long bag list keeps its rows, and shows what a bag opened there shows (${style})`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const touch = info.project.name === 'phone';
    await page.addInitScript((style) => localStorage.setItem('lantern-nds:menu-style', style), style);
    await skipSetup(page);
    await toField(page);
    await page.evaluate(() => (window.openSinnohApp!.game.state.bag.items = Array.from({ length: 40 }, (_, i) => ({ item: 'fixture:ITEM_LAMP_OIL' as Id, count: i + 1 }))));
    // By key and mouse: a tap brings a phone's touch controls back, and the next key lays the list out anew without them.
    await open(page, 'bag', false);
    const rows = bag(page).locator('[data-item]');
    await expect(rows).toHaveCount(40);
    // Each row that is put on the page, or has what is in it drawn again.
    await page.evaluate(() => {
      const list = document.querySelector<HTMLElement>('[data-long-list]')!;
      const seen = new Set<Node>();
      Object.assign(window, { drawnRows: seen });
      new MutationObserver((all) => all.forEach((m) => (m.target === list ? m.addedNodes.forEach((n) => (n as Element).matches('[data-item]') && seen.add(n)) : seen.add((m.target as Element).closest('[data-item]')!)))).observe(list, { childList: true, subtree: true });
    });
    const steps = 30;
    for (let i = 1; i <= steps; i++) {
      await page.keyboard.press('ArrowDown');
      await expect(rows.nth(i)).toHaveClass(/is-cursor/);
      // A press every tick would read as the key held, which scrolls faster.
      await page.waitForFunction(() => !window.openSinnohApp!.lastInput!.held.length);
    }
    expect(await page.evaluate(() => (window as unknown as { drawnRows: Set<Node> }).drawnRows.size)).toBe(0);
    await settle(page);
    const stepped = await shown(page);
    expect(stepped.scroll).toBeGreaterThan(0);
    expect(stepped.focus).toBe(`row:${steps}`);

    // Closed and opened again, the cursor is on the same row, in a list that is all new.
    await page.keyboard.press('KeyX');
    await expect(menu(page)).toBeVisible();
    await press(page, menu(page).locator('[data-entry="bag"]'), false);
    await expect(rows.nth(steps)).toHaveClass(/is-cursor/);
    await settle(page);
    expect(await shown(page)).toEqual(stepped);

    // A row far from the cursor takes a tap: its own item's actions.
    await press(page, rows.nth(steps - 3), touch);
    await expect.poll(async () => { const v = (await app(page)) as { cursor: number; menu?: object }; return [v.cursor, !!v.menu]; }).toEqual([steps - 3, true]);
    // The DS screen's list is out of reach behind the actions, which stand over Modern's.
    if (style === 'original') await expect(rows.nth(steps - 3).and(page.locator('[inert], [inert] *'))).toHaveCount(1);
    await page.keyboard.press('KeyX');
    await expect(rows.nth(steps - 3)).toBeFocused();
  });
}

test('the Modern bag: pockets, the item under the cursor, actions, the toss count and an empty pocket', async ({ page }, info) => {
  test.setTimeout(120_000);
  const project = info.project.name;
  const touch = project === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await skipSetup(page);
  await toField(page);
  await open(page, 'bag', touch);
  const root = bag(page);
  const pockets = root.locator('.os-rail [role="tab"]');
  await expect(pockets).toHaveCount(8);
  await expect(root.locator('.os-rail [aria-selected="true"]')).toHaveAttribute('data-tap', 'pocket:0');
  await expect(root.locator('.mm-bagrow')).toContainText(['Lamp Oil']);
  if (!touch) await expect(root.locator('.mm-stage .mm-plate')).toContainText('Lamp Oil');
  await expect(root.locator('.mm-desc')).not.toBeEmpty();
  // A phone's list keeps its height, whether the description under it has one line or two.
  if (touch) {
    const heights = await root.locator('.mm-desc').evaluate((e: HTMLElement) => ['a', 'a<br>b'].map((words) => ((e.innerHTML = words), e.offsetHeight)));
    expect(heights[0]).toBe(heights[1]);
  }
  await settle(page);
  await fitsModern(page, touch ? 44 : 36);
  await page.screenshot({ path: `${SHOTS}/${project}-bag.png` });

  // Left and right change the pocket, as on the DS; a tab does too.
  await page.keyboard.press('ArrowRight');
  await expect(root.locator('.os-rail [aria-selected="true"]')).toHaveAttribute('data-tap', 'pocket:1');
  await expect(root.locator('.mm-bagrow')).toContainText(['Tonic']);
  await press(page, pockets.nth(5), touch);
  await expect(root.locator('.os-rail [aria-selected="true"]')).toHaveAttribute('data-tap', 'pocket:5');
  await expect(root.locator('.mm-empty')).toBeVisible();
  await expect(root.locator('.os-foot .os-btn')).toHaveClass(/is-cursor/);
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-bag-empty.png` });
  await press(page, pockets.first(), touch);

  // A tap on the row, then the action window.
  await expect(root.locator('.mm-bagrow')).toContainText(['Lamp Oil']);
  await press(page, root.locator('.mm-bagrow').first(), touch);
  const actions = root.locator('.mm-prompt');
  await expect(actions).toBeVisible();
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-bag-actions.png` });
  await press(page, actions.locator('.os-item', { hasText: 'DROP' }), touch);

  // The count, then the question: the game's own flow in a dialog.
  await expect(root.locator('.mm-qty')).toBeVisible();
  await press(page, root.locator('[data-tap="qty:+1"]'), touch);
  await expect(root.locator('.mm-qty [data-tap="ok"]')).toContainText('2');
  await press(page, root.locator('[data-tap="ok"]'), touch);
  await expect(root.locator('[data-tap="no"]')).toBeVisible();
  await press(page, root.locator('[data-tap="no"]'), touch);
  await expect.poll(() => page.evaluate(() => window.openSinnohApp!.game.state.bag.items![0]!.count)).toBe(3);
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(menu(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  expect(errors).toEqual([]);
});

test('an action window over the Modern bag and party names what it is for, and the list behind it stays where it was', async ({ page }, info) => {
  test.setTimeout(120_000);
  const touch = info.project.name === 'phone';
  await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await skipSetup(page);
  await toField(page, '', touch);
  await page.evaluate(() => {
    const s = window.openSinnohApp!.game.state;
    while (s.party.length < 6) s.party.push(structuredClone(s.party[s.party.length % 3]!));
    s.bag.items = Array.from({ length: 40 }, (_, i) => ({ item: (i === 25 ? 'fixture:ITEM_REPEL' : 'fixture:ITEM_LAMP_OIL') as Id, count: i + 1 }));
  });
  /** Scrolls the list so the row is in its middle, opens its actions and closes them again: where the list stood each time. */
  const through = async (list: Locator, row: Locator, back: () => Promise<void>) => {
    // A finger after keys brings the touch controls back: the screen is drawn again for its new room, at the cursor.
    if (touch) await expect(page.locator('.ui-layer')).not.toHaveAttribute('data-controls', 'none');
    await settle(page);
    await list.evaluate((l, r) => (l.scrollTop += r!.getBoundingClientRect().top - l.getBoundingClientRect().top - (l.clientHeight - r!.clientHeight) / 2), await row.elementHandle());
    const top = () => list.evaluate((l) => Math.round(l.scrollTop));
    const before = await top();
    await press(page, row, touch);
    await expect(page.locator('.mm .mm-prompt')).toBeVisible();
    await settle(page);
    const open = await top();
    await back();
    await expect(page.locator('.mm .mm-prompt')).toHaveCount(0);
    await settle(page);
    return [before, open, await top()];
  };
  await open(page, 'bag', touch);
  const root = bag(page);
  const name = registries.items.get('fixture:ITEM_REPEL' as Id)!.name;
  const [before, over, after] = await through(root.locator('.mm-list'), root.locator('.mm-bagrow').nth(25), async () => {
    // On a phone over its actions, elsewhere on the plate beside them.
    await expect(root.locator(touch ? '.mm-sheet > .mm-name' : '.mm-stage .mm-plate > .mm-name')).toHaveText(new RegExp(`^${name}\\D*26$`));
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-bag-scrolled-actions.png` });
    await page.keyboard.press('KeyX');
  });
  expect(before).toBeGreaterThan(0);
  expect([over, after]).toEqual([before, before]);
  // Another pocket starts at its top.
  await page.keyboard.press('ArrowRight');
  await expect(root.locator('.mm-bagrow')).toContainText(['Tonic']);
  await page.keyboard.press('ArrowLeft');
  await expect(root.locator('.mm-bagrow')).toHaveCount(40);
  await close(page);

  // The party's six rows fit nearly every view: a low list stands for the ones where they scroll.
  await page.addStyleTag({ content: '.mm .mm-party-list { max-height: 160px; }' });
  await open(page, 'pokemon', touch);
  const rows = party(page).locator('.mm-slot');
  const list = party(page).locator('.mm-party-list');
  expect(await list.evaluate((l) => l.scrollHeight - l.clientHeight), 'the party scrolls').toBeGreaterThan(8);
  const [was, sheet, then] = await through(list, rows.nth(4), () => page.keyboard.press('KeyX'));
  expect(was).toBeGreaterThan(0);
  expect([sheet, then]).toEqual([was, was]);
});

test('the Modern party: the level-up numbers stand without the question the screen had', async ({ page }, info) => {
  const touch = info.project.name === 'phone';
  await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await skipSetup(page);
  await toField(page);
  await open(page, 'pokemon', touch);
  await press(page, party(page).locator('.mm-slot').first(), touch);
  // The other windows keep theirs.
  await expect(party(page).locator('.mm-prompt')).toBeVisible();
  const prompt = ((await app(page)) as PartyView).prompt;
  await expect(party(page).locator('.mm-prompt > .mm-prompt-line')).toHaveText(prompt);
  // The model's level-up window (party.ts `stats`): rows without a cursor under the message.
  await page.evaluate(() => {
    const game = window.openSinnohApp!.game;
    const view = game.app.bind(game);
    game.app = () => ({ ...view(), menu: { entries: [{ label: 'STAMINA', right: '+3' }], cursor: -1 }, message: { text: 'Up a level!', waiting: false } }) as never;
  });
  await expect(party(page).locator('.mm-prompt')).toContainText('+3');
  await expect(party(page).locator('.mm-prompt-line', { hasText: prompt })).toHaveCount(0);
});

test('the Modern summary: the Pokémon beside its pages (one sheet at a desk, a pager on a phone), moves, keys and taps', async ({ page }, info) => {
  test.setTimeout(120_000);
  const project = info.project.name;
  const touch = project === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await skipSetup(page);
  await toField(page);
  await open(page, 'pokemon', touch);
  await press(page, party(page).locator('.mm-slot').first(), touch);
  await press(page, party(page).locator('.mm-prompt .os-item').first(), touch);
  const root = page.locator('[data-screen="summary"]');
  await expect(root).toHaveClass(/mm-sum/);
  await expect(page.locator('.sum-bg')).toHaveCount(0);
  const view = async () => (await app(page)) as { page: string; moves: { cursor: number | null } };
  const title = root.locator('.os-tab');
  const body = root.locator('.mm-page');
  await expect(title).toContainText('Emberkit');
  await expect(body).toHaveAttribute('data-page', 'info');
  await expect(body).toBeFocused();
  await settle(page);
  await fitsModern(page, touch ? 44 : 36);
  await page.screenshot({ path: `${SHOTS}/${project}-summary.png` });

  // Left and right turn the page, up and down change the Pokémon: the game's own keys.
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await view()).page).toBe('memo');
  await page.keyboard.press('ArrowDown');
  await expect(title).toContainText('Skylet');
  await page.keyboard.press('ArrowUp');
  await expect(title).toContainText('Emberkit');
  // The pager's arrows and the Pokémon's do the same by touch; on the sheet every page is there and a click opens one.
  const pages = ['info', 'memo', 'skills', 'moves', 'ribbons'];
  const turn = (id: string) => press(page, touch ? root.locator('.mm-pagestep').last() : root.locator(`.mm-sect-${id} h3`), touch);
  await expect(root.locator('.mm-sect')).toHaveCount(touch ? 0 : pages.length);
  await expect(body).toHaveCount(1);
  await turn('skills');
  await expect(body).toHaveAttribute('data-page', 'skills');
  await expect(root.locator('.mm-stats .os-hp')).toHaveCount(1);
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-summary-skills.png` });
  await press(page, root.locator('[data-tap="next"]'), touch);
  await expect(title).toContainText('Skylet');
  await press(page, root.locator('[data-tap="prev"]'), touch);
  await expect(title).toContainText('Emberkit');

  // BATTLE MOVES (CONDITION shows once the Contest Hall was visited: modern-menus.rom.spec.ts): A picks the first move,
  // its detail shows, and the row holds the focus; B lets go.
  await page.keyboard.press('ArrowRight');
  await expect(body).toHaveAttribute('data-page', 'moves');
  await page.keyboard.press('KeyZ');
  await expect.poll(async () => (await view()).moves.cursor).toBe(0);
  await expect(root.locator('.mm-move.is-cursor')).toBeFocused();
  await expect(root.locator('.mm-movedetail .mm-desc')).not.toBeEmpty();
  await expect(root.locator('[data-tap="prev"]')).toHaveCount(0);
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-summary-moves.png` });
  await fitsModern(page, touch ? 44 : 36);
  await page.keyboard.press('KeyX');
  await expect.poll(async () => (await view()).moves.cursor).toBe(null);
  // A tap selects a move, as on the original screen.
  await press(page, root.locator('.mm-move').first(), touch);
  await expect.poll(async () => (await view()).moves.cursor).toBe(0);
  await page.keyboard.press('KeyX');
  await expect.poll(async () => (await view()).moves.cursor).toBe(null);

  // A move clicked in the sheet from another page opens its page and picks it.
  if (!touch) {
    await turn('info');
    await expect(body).toHaveAttribute('data-page', 'info');
    await root.locator('.mm-move').first().click();
    await expect(body).toHaveAttribute('data-page', 'moves');
    await expect.poll(async () => (await view()).moves.cursor).toBe(0);
    await page.keyboard.press('KeyX');
    await expect.poll(async () => (await view()).moves.cursor).toBe(null);
  }
  await turn('ribbons');
  await expect(body).toHaveAttribute('data-page', 'ribbons');
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-summary-ribbons.png` });
  // Back, the footer's button, returns to the party.
  await press(page, root.locator('.os-foot [data-tap="back"]'), touch);
  await expect(party(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('the Modern PC: the box and the party beside it, the preview, moving and marking, keys and taps', async ({ page }, info) => {
  test.setTimeout(150_000);
  const project = info.project.name;
  const touch = project === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await skipSetup(page);
  await toField(page);
  // Two Pokémon in the first box, then the room's PC script (it opens MOVE POKéMON).
  const state = await page.evaluate(() => window.openSinnohApp!.game.state);
  const boxed = (
    [
      ['SPECIES_SKYLET', 3],
      ['SPECIES_DRIPLING', 6],
    ] as const
  ).map(([sp, level], i) => setupPokemon(state as GameState, registries, 10 + i, `fixture:${sp}` as Id, level));
  boxed[1]!.heldItem = 'fixture:ITEM_TONIC' as Id;
  await page.evaluate((boxed) => {
    const s = window.openSinnohApp!.game.state;
    s.boxes[0]!.slots[0] = boxed[0]!;
    s.boxes[0]!.slots[7] = boxed[1]!;
    const g = window.openSinnohApp!.game;
    g.scripts.start({ label: 'fixture:Common_PC' as never, zone: g.state.player.zone, source: 'test' });
  }, boxed);
  // A on the computer's line, once: a second A would open the first Pokémon's actions.
  await page.waitForFunction(() => window.openSinnohApp!.game.scripts.view().message?.waitingForInput === true);
  await page.keyboard.press('KeyZ');
  await expect(page.locator('[data-screen="storage"]')).toBeVisible();
  const root = page.locator('[data-screen="storage"]');
  const view = async () => (await app(page)) as { area: string; cursor: number; box: { index: number }; held: unknown; menu: unknown };
  await expect(root).toHaveClass(/mm-pc/);
  await expect(page.locator('.box-board')).toHaveCount(0);
  await expect(root.locator('.mm-box .mm-cell')).toHaveCount(30);
  await expect(root.locator('.mm-boxparty .mm-cell')).toHaveCount(6);
  await expect(root.locator('.mm-boxparty .mm-cell.filled')).toHaveCount(3);
  await expect(root.locator('.mm-box .mm-cell').nth(7).locator('.mm-held')).toHaveCount(1);
  await expect(root.locator('.mm-cell.is-cursor')).toBeFocused();
  await expect(root.locator('.mm-right')).toContainText('Skylet');
  await settle(page);
  await fitsModern(page, touch ? 44 : 36);
  await page.screenshot({ path: `${SHOTS}/${project}-pc.png` });

  // The d-pad walks the grid as the game does: right, down a row, up to the header, the box's arrows, back down.
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await view()).cursor).toBe(1);
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await view()).cursor).toBe(7);
  await expect(root.locator('.mm-right')).toContainText('Dripling');
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await view()).cursor).toBe(1);
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await view()).area).toBe('header');
  await expect(root.locator('.mm-boxname')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await view()).box.index).toBe(1);
  await press(page, root.locator('[data-tap="box:-1"]'), touch);
  await expect.poll(async () => (await view()).box.index).toBe(0);

  // A tap on a Pokémon: the action window; MOVE takes it in hand, a tap on an empty slot puts it there.
  await press(page, root.locator('[data-tap="slot:0"]'), touch);
  await expect(root.locator('.mm-prompt')).toBeVisible();
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-pc-actions.png` });
  await press(page, root.locator('.mm-prompt [data-tap="menu:0"]'), touch);
  await expect.poll(async () => (await view()).held).not.toBeNull();
  await expect(root.locator('.mm-cell.is-cursor .mm-hand')).toHaveCount(1);
  await expect(root.locator('.mm-right')).toContainText('Skylet');
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-pc-holding.png` });
  await press(page, root.locator('[data-tap="slot:3"]'), touch);
  await expect.poll(() => page.evaluate(() => window.openSinnohApp!.game.state.boxes[0]!.slots[3]?.species)).toBe('fixture:SPECIES_SKYLET');

  // MARK: the six marks toggle, CONFIRM keeps them.
  await press(page, root.locator('[data-tap="slot:3"]'), touch);
  await press(page, root.locator('.mm-prompt [data-tap="menu:4"]'), touch);
  const marks = root.locator('.mm-prompt');
  await expect(marks.locator('.mm-markrow')).toHaveCount(6);
  await press(page, marks.locator('[data-tap="mark:1"]'), touch);
  await expect(marks.locator('[data-tap="mark:1"]')).toHaveAttribute('aria-pressed', 'true');
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-pc-marks.png` });
  await press(page, marks.locator('[data-tap="mark:6"]'), touch);
  await expect.poll(() => page.evaluate(() => window.openSinnohApp!.game.state.boxes[0]!.slots[3]!.markings)).toBe(2);
  await expect(root.locator('.mm-right .mm-marks')).toHaveAttribute('aria-label', 'Triangle');

  // The party column: right from the grid's last column.
  for (const at of [4, 5]) {
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await view()).cursor).toBe(at);
  }
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await view()).area).toBe('party');
  await expect(root.locator('.mm-boxparty .mm-cell.is-cursor')).toBeFocused();
  await expect(root.locator('.mm-right')).toContainText('Emberkit');
  await press(page, root.locator('.os-foot [data-tap="close"]'), touch);
  // The question is in the dialog with its answers, not behind it.
  await expect(root.locator('.os-dlg [data-tap="yes"]')).toBeVisible();
  await expect(root.locator('.os-dlg h3')).toHaveText(/\S/);
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-pc-close.png` });
  await press(page, root.locator('[data-tap="yes"]'), touch);
  await expect(root).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the Modern Pokédex: the list beside the species, an entry and its pages, the search', async ({ page }, info) => {
  test.setTimeout(120_000);
  const project = info.project.name;
  const touch = project === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await skipSetup(page);
  await toField(page);
  await page.evaluate(() => {
    const d = window.openSinnohApp!.game.state.pokedex;
    d.obtained = true;
    d.seen.push('fixture:SPECIES_EMBERKIT' as never, 'fixture:SPECIES_SKYLET' as never, 'fixture:SPECIES_DRIPLING' as never);
    d.caught.push('fixture:SPECIES_EMBERKIT' as never, 'fixture:SPECIES_DRIPLING' as never);
  });
  await open(page, 'pokedex', touch);
  const root = page.locator('[data-screen="pokedex"]');
  const view = async () => (await app(page)) as { screen: string; cursor: number; page?: string };
  await expect(root).toHaveClass(/mm-dex-list/);
  await expect(page.locator('.dex-list-sheet')).toHaveCount(0);
  const rows = root.locator('.mm-dexrow');
  expect(await rows.count()).toBeGreaterThanOrEqual(3);
  await expect(root.locator('.mm-dexrow.is-cursor')).toBeFocused();
  await expect(root.locator('.os-tab')).toContainText(/\d/);
  await settle(page);
  await fitsModern(page, touch ? 44 : 36);
  await page.screenshot({ path: `${SHOTS}/${project}-dex.png` });

  // The d-pad moves the cursor; the detail follows it. A tap selects a row; its picture opens the entry.
  const start = (await view()).cursor;
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await view()).cursor).toBe(start + 1);
  const name = (await root.locator('.mm-dexrow.is-cursor .lab').textContent())!;
  await expect(root.locator('.mm-right')).toContainText(name);
  // A species not seen yet: its plate holds the number and the dashes, no taller, and the picture stays where it was.
  if (!touch) {
    const place = () => root.locator('.mm-stage').evaluate((s) => ({ plate: s.querySelector('.mm-plate')!.getBoundingClientRect().height, top: s.querySelector('.mm-plate')!.getBoundingClientRect().top }));
    const known = await place();
    while (await root.locator('.mm-dexrow.is-cursor[data-species]').count()) {
      const at = (await view()).cursor;
      expect(at).toBeGreaterThan(0);
      await page.keyboard.press('ArrowUp');
      await expect.poll(async () => (await view()).cursor).toBe(at - 1);
    }
    const unknown = await place();
    expect(unknown.top).toBe(known.top);
    expect(unknown.plate).toBeLessThan(80);
  }
  const seen = root.locator('.mm-dexrow[data-species]').first();
  await press(page, seen, touch);
  await expect(seen).toHaveClass(/is-cursor/);
  await press(page, root.locator('[data-tap="open"]'), touch);
  await expect.poll(async () => (await view()).screen).toBe('entry');

  // The entry: the Pokémon beside its page; left and right turn the page, up and down step to the next species.
  await expect(root).toHaveClass(/mm-dex-entry/);
  await expect(root.locator('.mm-page')).toHaveAttribute('data-page', 'info');
  await settle(page);
  await fitsModern(page, touch ? 44 : 36);
  await page.screenshot({ path: `${SHOTS}/${project}-dex-entry.png` });
  await press(page, root.locator('.os-foot [data-tap="back"]'), touch);
  await expect(root).toHaveClass(/mm-dex-list/);

  // The search: a row per filter, ◀ value ▶, OK.
  await press(page, root.locator('.os-foot [data-tap="search"]'), touch);
  await expect(root).toHaveClass(/mm-dex-search/);
  await expect(root.locator('.mm-searchrow.is-cursor')).toBeFocused();
  const first = root.locator('.mm-searchrow').first();
  const before = await first.locator('.mm-searchchoice').textContent();
  await press(page, first.locator('.mm-pagestep').last(), touch);
  await expect(first.locator('.mm-searchchoice')).not.toHaveText(before!);
  await settle(page);
  await fitsModern(page, touch ? 44 : 36);
  await page.screenshot({ path: `${SHOTS}/${project}-dex-search.png` });
  await page.keyboard.press('KeyX');
  await expect(root).toHaveClass(/mm-dex-list/);
  await press(page, root.locator('.os-foot [data-tap="quit"]'), touch);
  await expect(menu(page)).toBeVisible();
  expect(errors).toEqual([]);
});

// The PC's compare mode (open_pokemon_storage 4), both drawings from the same view: the two sides, the cursor moving
// the live side, SET ON LEFT / the next page, and B leaving through the exit question.
for (const style of ['original', 'modern'] as const) {
  test(`the PC's compare mode, ${style}: two Pokémon side by side, the live side follows the cursor, B leaves`, async ({ page }, info) => {
    test.setTimeout(150_000);
    const project = info.project.name;
    const touch = project === 'phone';
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (style === 'modern') await page.addInitScript(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
    await skipSetup(page);
    await toField(page);
    const state = await page.evaluate(() => window.openSinnohApp!.game.state);
    const boxed = (
      [
        ['SPECIES_SKYLET', 3],
        ['SPECIES_DRIPLING', 6],
      ] as const
    ).map(([sp, level], i) => setupPokemon(state as GameState, registries, 10 + i, `fixture:${sp}` as Id, level));
    await page.evaluate((boxed) => {
      const g = window.openSinnohApp!.game;
      g.state.boxes[0]!.slots[0] = boxed[0]!;
      g.state.boxes[0]!.slots[1] = boxed[1]!;
      g.scripts.start({ label: 'fixture:Common_PC_Compare' as never, zone: g.state.player.zone, source: 'test' });
    }, boxed);
    await page.waitForFunction(() => window.openSinnohApp!.game.scripts.view().message?.waitingForInput === true);
    await page.keyboard.press('KeyZ');
    const view = async () =>
      (await app(page)) as { mode: string; area: string; cursor: number; menu: unknown; compare: { page: string; live: number; sides: ({ name: string } | null)[] } };
    await expect.poll(async () => (await view())?.mode).toBe('compare');
    // The Modern drawing is the table; the Original's is the DS pair with the compare board.
    const names = style === 'modern' ? page.locator('[data-screen="storage"] .mm-compare th[class^="side-"]') : page.locator('[data-screen] .compare-touch .cmp-name');
    const set = (side: 0 | 1) => page.locator(`[data-tap="compare:${side}"]`);
    const problems = async () => {
      if (style === 'modern') {
        const root = page.locator('[data-screen="storage"]');
        await expect(root).toHaveClass(/mm-pc/);
        await expect(root.locator('.mm-comparebox')).toBeVisible();
        await fitsModern(page, touch ? 44 : 36);
      } else {
        await expect(page.locator('.compare-touch')).toBeVisible();
        expect(await screenProblems(page)).toEqual([]);
      }
    };

    // Opens on the box's header with nothing set on either side.
    expect(await view()).toMatchObject({ area: 'header', compare: { page: 'stats', live: 0, sides: [null, null] } });
    await settle(page);
    await problems();
    await page.screenshot({ path: `${SHOTS}/${project}-pc-compare-${style}-empty.png` });

    // Down into the box: the live (left) side shows the Pokémon under the cursor.
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await view()).area).toBe('box');
    await expect.poll(async () => (await view()).compare.sides[0]?.name).toBe('Skylet');
    expect((await view()).compare.sides[1]).toBeNull();
    await expect(names.first()).toContainText('Skylet');

    // A: the action window; SET ON LEFT keeps Skylet there and the right side goes live.
    await page.keyboard.press('KeyZ');
    await expect.poll(async () => (await view()).menu).not.toBeNull();
    await settle(page);
    await problems();
    await press(page, page.locator('[data-tap="menu:0"]'), touch);
    await expect.poll(async () => (await view()).compare.live).toBe(1);
    await expect(set(1)).not.toHaveAttribute('aria-disabled', 'true');
    await expect(set(0)).toHaveAttribute('aria-disabled', 'true');

    // The cursor over Dripling: it shows on the right, Skylet stays on the left.
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await view()).cursor).toBe(1);
    await expect.poll(async () => (await view()).compare.sides.map((s) => s?.name)).toEqual(['Skylet', 'Dripling']);
    await expect(names.nth(0)).toContainText('Skylet');
    await expect(names.nth(1)).toContainText('Dripling');
    await settle(page);
    await problems();
    await page.screenshot({ path: `${SHOTS}/${project}-pc-compare-${style}-stats.png` });

    // Back to the first Pokémon: the right side shows it too, the left keeps the one that was set.
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await view()).compare.sides.map((s) => s?.name)).toEqual(['Skylet', 'Skylet']);
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await view()).compare.sides[1]?.name).toBe('Dripling');

    // The next page twice: contest, then moves, then round to stats.
    await press(page, page.locator('[data-tap="compare:page"]'), touch);
    await expect.poll(async () => (await view()).compare.page).toBe('contest');
    await settle(page);
    await problems();
    await press(page, page.locator('[data-tap="compare:page"]'), touch);
    await expect.poll(async () => (await view()).compare.page).toBe('moves');
    await settle(page);
    await problems();
    await page.screenshot({ path: `${SHOTS}/${project}-pc-compare-${style}-moves.png` });
    await press(page, page.locator('[data-tap="compare:page"]'), touch);
    await expect.poll(async () => (await view()).compare.page).toBe('stats');

    // B asks "Continue Box operations?"; No closes the PC and the script ends.
    await page.keyboard.press('KeyX');
    await expect(page.locator('[data-tap="no"]')).toBeVisible();
    await press(page, page.locator('[data-tap="no"]'), touch);
    await expect(page.locator('[data-screen]')).toHaveCount(0);
    expect(await page.evaluate(() => window.openSinnohApp!.game.app())).toBeNull();
    expect(errors).toEqual([]);
  });
}
