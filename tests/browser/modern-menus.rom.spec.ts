/**
 * The Modern party, bag, summary, PC and Pokédex on the real ROM (OPENSINNOH_NDS_ROM; skipped without it), desktop and phone, in normal play
 * (replays keep the original drawing): a save made on the bridge, CONTINUEd from the title, the screens drawn with the
 * ROM's sprites and item icons, a name's ♂ as an icon, then the bag and party a battle opens.
 * Screenshots go to test-artifacts/modern-menus-rom (gitignored: ROM content, never commit), or OPENSINNOH_MODERN_SHOTS.
 */
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { setupPokemon, type GameState, type PokedexEntryView, type Registries } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { fastForward, fastTitle, setFastSpeed, walk } from './intro.ts';
import { runReplay } from './replay.ts';
import { romContext, resetRomDevice } from './rom-context.ts';
import { saveSlot } from './save.ts';
import { settle } from './settle.ts';
import { spokenText } from '../../packages/text/src/index.ts';
import { appStrings } from './words.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = process.env.OPENSINNOH_MODERN_SHOTS ?? 'test-artifacts/modern-menus-rom';

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

/** A team with every case the list shows, on Route 202 beside its grass. */
const TEAM = `party 0 platinum:SPECIES_PIPLUP 18
party 1 platinum:SPECIES_NIDORAN_M 12
party 2 platinum:SPECIES_STARLY 9
party 3 platinum:SPECIES_BIDOOF 7
party 4 platinum:SPECIES_SHINX 11
set state party[0].hp 9
set state party[0].heldItem "platinum:ITEM_ORAN_BERRY"
set state party[1].status "poison"
set state party[2].hp 0
set state party[3].hp 14
give item platinum:ITEM_POTION 4
give item platinum:ITEM_ANTIDOTE 2
give item platinum:ITEM_POKE_BALL 5
give item platinum:ITEM_ORAN_BERRY 3
set state party[0].ribbons [0,3,5,10,20]
set flag platinum:FLAG_CONTEST_HALL_VISITED true
set var platinum:VAR_ROUTE_202_STATE 1
warp platinum:MAP_HEADER_ROUTE_202 178 827 up
until idle
`;

let registries: Registries;
let context: BrowserContext;
let page: Page;
const errors: string[] = [];
const itemName = (item: string) => registries.items.get(`platinum:${item}` as Id)!.name;
const romText = (name: string) => spokenText(registries.texts.get(`platinum:${name}` as Id)!.text);
const tap = (target: Locator) => (test.info().project.name === 'phone' ? target.tap() : target.click());
/** The room's layout (modern.ts menuLayout): a phone's two show one page at a time. */
const layoutOf = (root: Locator) => root.getAttribute('data-layout');
const paged = async (root: Locator) => ['phone', 'side'].includes((await layoutOf(root))!);
const shot = async (name: string) => {
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
};

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(420_000);
  registries = loadGamePacks([romSlice().pack]).registries;
  context = await romContext(browser, info.project.use);
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await resetRomDevice(page);
  await fastTitle(page);
  await setFastSpeed(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  await page.evaluate(() => window.openSinnohGame!.reset(1));
  const result = await runReplay(pageDriver(page, SHOTS, 'modern'), TEAM, { registries, name: 'modern-menus team', seed: 1, repeat: false });
  expect(result.error).toBeUndefined();
  await page.evaluate(() => {
    for (let i = 0; i < 600 && !window.openSinnohApp!.game.canSave(); i++) window.openSinnohGame!.advance(1);
  });
  await saveSlot(page);
  await page.evaluate(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await page.goto('/');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 60_000 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.openSinnohTitle?.focused === 'continue', undefined, { timeout: 60_000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 30_000 });
  await page.waitForFunction(() => (window.openSinnohApp?.ticks ?? 0) > 30 && !window.openSinnohApp!.sceneLoading(), undefined, { timeout: 60_000 });
});

test.afterAll(async () => {
  await page?.close();
});

const closeAll = () =>
  expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-screen]')).toHaveCount(0, { timeout: 500 });
  }).toPass();

async function entry(name: 'pokemon' | 'bag' | 'pokedex'): Promise<void> {
  await tap(page.getByRole('button', { name: appStrings().aria.hud.menu, exact: true }));
  await tap(page.locator(`[data-screen="start-menu"] [data-entry="${name}"]`));
}

test('the party: ROM icons and the front picture, status, HP, held item, ♂ as an icon', async () => {
  await entry('pokemon');
  const root = page.locator('[data-screen="party"]');
  await expect(root.locator('.mm-slot')).toHaveCount(5);
  await expect.poll(() => root.locator('.mm-slot .mon-icon-sprite').evaluateAll((e) => e.filter((n) => (n as HTMLElement).style.backgroundImage.startsWith('url(')).length)).toBe(5);
  await expect(root.locator('.mm-slot').nth(1).locator('.lab .os-ico[data-icon="male"]')).toHaveCount(1);
  // Status: the ROM's picture, named in words; two statuses, two pictures.
  const status = (i: number) => root.locator('.mm-slot').nth(i).locator('.mm-status');
  await expect(status(1)).toHaveAttribute('aria-label', appStrings().aria.condition.poison);
  const picture = (i: number) => status(i).locator('canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height, c.toDataURL()]);
  const [poison, fainted] = [await picture(1), await picture(2)];
  expect(poison[0]).toBeGreaterThan(0);
  expect(poison[2]).not.toBe(fainted[2]);
  await expect(root.locator('.mm-slot').first().locator('.mm-held')).toHaveCount(1);
  // A phone's six rows are the whole screen; with room the Pokémon stands beside them with its facts.
  if ((await layoutOf(root)) !== 'phone') {
    await expect(root.locator('.mm-info')).toContainText(itemName('ITEM_ORAN_BERRY'));
    await expect(root.locator('.mm-info .mm-factmove .mm-type canvas')).toHaveCount(4);
    const painted = () => root.locator('.mm-pic canvas').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v) => v > 0));
    await expect.poll(painted).toBe(true);
  }
  await shot('party');
  if ((await layoutOf(root)) !== 'phone') {
    // On the way out the stage keeps the last member shown.
    const last = (await root.locator('.mm-slot').last().locator('.lab').first().textContent())!.trim();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown', { delay: 120 });
    await expect(root.locator('.os-btn.is-cursor')).toHaveCount(1);
    await expect(root.locator('.mm-plate .mm-name')).toContainText(last);
    await expect(root.locator('.mm-pic canvas')).toHaveCount(1);
  }
  await tap(root.locator('.mm-slot').nth(1));
  await expect(root.locator('.mm-prompt')).toBeVisible();
  await shot('party-actions');
  await closeAll();
  expect(errors).toEqual([]);
});

test('the bag: ROM item icons, pockets, the description', async () => {
  await entry('bag');
  const root = page.locator('[data-screen="bag"]');
  await expect(root.locator('.os-rail [role="tab"]')).toHaveCount(8);
  await tap(root.locator('.os-rail [role="tab"]').nth(1));
  await expect(root.locator('.mm-bagrow')).toHaveCount(2);
  await expect(root.locator('.mm-bagrow').first()).toContainText(itemName('ITEM_POTION'));
  await expect(root.locator('.mm-bagrow .item-icon').first()).toHaveCSS('background-image', /url\(/);
  await expect(root.locator('.mm-desc')).toContainText(/HP|KP|ＨＰ/);
  await shot('bag');
  await closeAll();
  expect(errors).toEqual([]);
});

test('the bag: every item stands with its whole name, in every pocket at every size', async () => {
  test.setTimeout(120_000);
  const kept = await page.evaluate(() => structuredClone(window.openSinnohApp!.game.state.bag));
  const all = [...registries.items.values()].filter((i) => i.pocket).map((i) => ({ item: i.id, pocket: i.pocket, count: i.pocket === 'key' ? 1 : 99 }));
  await page.evaluate((all) => {
    const { bag } = window.openSinnohApp!.game.state;
    for (const p of Object.keys(bag)) bag[p] = all.filter((i) => i.pocket === p).map(({ item, count }) => ({ item, count }));
  }, all);
  const room = page.viewportSize()!;
  await entry('bag');
  const root = page.locator('[data-screen="bag"]');
  const sizes = test.info().project.name === 'phone' ? [[360, 640], [390, 844], [667, 375], [844, 390]] : [[768, 1024], [820, 1180], [1024, 768], [1180, 820], [1280, 720], [1366, 768], [1440, 900], [1920, 1080]];
  // Whole: nothing past its box, and on one line where the room is not a phone's (two at most there, in the row's height, and in Japanese, whose letters are wide).
  const cut = () => root.evaluate((e) => {
    const lines = e.matches("[data-layout='side'], [data-layout='phone'], :lang(ja)") ? 2 : 1;
    const words = [...e.querySelectorAll<HTMLElement>('.mm-bagrow .lab, .mm-name .lab, .os-rail .rl')].filter((n) => getComputedStyle(n).position !== 'absolute');
    return words.filter((n) => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > lines * parseFloat(getComputedStyle(n).lineHeight) + 4 || (n.closest('.mm-bagrow')?.clientHeight ?? 0) > 46).map((n) => n.textContent);
  });
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width: width!, height: height! });
    for (let i = 0; i < 8; i++) {
      await root.locator('.os-rail [role="tab"]').nth(i).evaluate((t: HTMLElement) => t.click());
      await expect(root.locator('.os-rail [role="tab"]').nth(i)).toHaveAttribute('aria-selected', 'true');
      await settle(page);
      expect(await cut(), `${width}x${height}, pocket ${i}`).toEqual([]);
    }
  }
  await page.setViewportSize(room);
  await closeAll();
  await page.evaluate((bag) => Object.assign(window.openSinnohApp!.game.state.bag, bag), kept);
  expect(errors).toEqual([]);
});

test('CHECK TAG opens a Modern berry tag over the Modern bag', async () => {
  await page.evaluate(() => window.openSinnohApp!.game.state.bag.berries!.unshift({ item: 'platinum:ITEM_CHERI_BERRY' as Id, count: 1 }));
  await entry('bag');
  const bag = page.locator('[data-screen="bag"]');
  await tap(bag.locator('.os-rail [role="tab"]').nth(4));
  await tap(bag.locator('.mm-bagrow').first());
  await tap(bag.locator('.mm-prompt .os-item').filter({ hasText: romText('Bag_Text_CheckTag') }));
  const tag = page.locator('[data-screen="berry-tag"]');
  await expect(tag).toHaveClass(/mm-tag/);
  await expect(tag.locator('.mm-name')).toContainText('01');
  await expect(tag.locator('.mm-pic canvas')).toBeVisible();
  await expect(tag.locator('.mm-flavors .lab')).toHaveCount(5);
  await expect(tag.locator('[data-tap="up"]')).toHaveAttribute('aria-disabled', 'true');
  await tap(tag.locator('[data-tap="down"]'));
  await expect(tag.locator('.mm-name')).toContainText('07');
  // The flavours' names stand around the graph, inside the window.
  const out = await tag.locator('.mm-tagchart').evaluate((e) => {
    const box = e.getBoundingClientRect();
    return [...e.querySelectorAll('.lab')].filter((l) => { const r = l.getBoundingClientRect(); return r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom; }).map((l) => l.textContent);
  });
  expect(out).toEqual([]);
  await shot('berry-tag');
  await tap(tag.locator('[data-tap="back"]'));
  await expect(bag).toBeVisible();
  await closeAll();
  await page.evaluate(() => window.openSinnohApp!.game.state.bag.berries!.shift());
  expect(errors).toEqual([]);
});

test('Mail: a letter marks its holder, its MAIL menu reads and takes it, and the bag has CHECK', async () => {
  // A letter the player wrote (services newMail), held by the first Pokémon; one more in the Mail pocket.
  await page.evaluate(() => {
    const s = window.openSinnohApp!.game.state;
    const item = 'platinum:ITEM_AIR_MAIL' as Id;
    s.party[1]!.heldItem = item;
    s.party[1]!.mail = { item, writer: { name: s.names.player, id: s.trainerId, gender: s.gender }, icons: [], sentences: [null, null, null] };
    s.bag.mail = [{ item, count: 1 }];
  });
  const letter = spokenText(itemName('ITEM_AIR_MAIL'));
  await entry('pokemon');
  const root = page.locator('[data-screen="party"]');
  const holder = root.locator('.mm-slot').nth(1);
  await expect(holder.locator('.mm-held [data-icon="mail"]')).toHaveAttribute('aria-label', letter);
  await expect(root.locator('.mm-slot').first().locator('.mm-held [data-icon="bag"]')).toHaveCount(1);
  await tap(holder);
  const actions = root.locator('.mm-prompt .os-item');
  await expect(actions.filter({ hasText: romText('PartyMenu_Text_Mail') })).toHaveCount(1);
  if ((await layoutOf(root)) === 'desk') await expect(root.locator('.mm-info')).toContainText(letter);
  // NIDORAN♂'s sign stays in the question's line.
  await expect(root.locator('.mm-prompt-line .os-ico[data-icon="male"]').first()).toHaveCSS('display', 'inline-block');
  await shot('mail-actions');
  await tap(actions.filter({ hasText: romText('PartyMenu_Text_Mail') }));
  await expect(actions.filter({ hasText: romText('PartyMenu_Text_MailTake') })).toHaveCount(1);
  await shot('mail-menu');
  await tap(actions.filter({ hasText: romText('PartyMenu_Text_MailRead') }));
  await expect(page.locator('.mail-screen')).toBeVisible();
  await page.keyboard.press('KeyX');
  await expect(page.locator('.mail-screen')).toHaveCount(0);
  await closeAll();
  await entry('bag');
  const bag = page.locator('[data-screen="bag"]');
  await tap(bag.locator('.os-rail [role="tab"]').nth(5));
  await expect(bag.locator('.mm-bagrow').first()).toContainText(letter);
  await tap(bag.locator('.mm-bagrow').first());
  await expect(bag.locator('.mm-prompt .os-item').filter({ hasText: romText('Bag_Text_Check') })).toHaveCount(1);
  await shot('mail-bag');
  await closeAll();
  await page.evaluate(() => {
    const s = window.openSinnohApp!.game.state;
    delete s.party[1]!.mail;
    s.party[1]!.heldItem = null;
    s.bag.mail = [];
  });
  expect(errors).toEqual([]);
});

test('the summary: the ROM front picture, ball, type and ribbon art, its words on every page', async () => {
  await entry('pokemon');
  await tap(page.locator('[data-screen="party"] .mm-slot').first());
  await tap(page.locator('[data-screen="party"] .mm-prompt .os-item').first());
  const root = page.locator('[data-screen="summary"]');
  const body = root.locator('.mm-page');
  await expect(root).toHaveClass(/mm-sum/);
  await expect(root.locator('.mm-ball canvas')).toHaveCount(1);
  await expect(root.locator('.mm-plate .mm-type canvas')).toHaveCount(1);
  await expect(root.locator('.mm-plate')).toContainText(itemName('ITEM_ORAN_BERRY'));
  await expect(body).toHaveAttribute('data-page', 'info');
  const phone = await paged(root);
  await expect(root.locator(phone ? '.mm-pagetitle' : '.mm-page .mm-sectname')).toHaveText(romText('PokemonSummary_Text_PageTitleInfo'));
  await shot('summary');
  for (const id of ['memo', 'skills', 'condition', 'moves', 'ribbons'] as const) {
    await tap(phone ? root.locator('.mm-pagestep').last() : root.locator(`.mm-sect-${id} h3`));
    await expect(body).toHaveAttribute('data-page', id);
    if (id === 'condition') {
      const words = ['Cool', 'Beauty', 'Cute', 'Smart', 'Tough'].map((w) => romText(`ContestCommon_Text_${w}`));
      await expect(root.locator('.mm-graph')).toHaveAttribute('aria-label', new RegExp(words.map((w) => `${w} \\d+`).join(', ')));
    }
    if (id === 'moves') await expect.poll(() => root.locator('.mm-move .mm-type canvas').count()).toBeGreaterThan(0);
    if (id === 'ribbons') await expect(root.locator('.mm-ribbon canvas')).toHaveCount(5);
    await shot(`summary-${id}`);
  }
  // A ribbon picked by touch shows its name and description.
  await tap(root.locator('.mm-ribbon').nth(1));
  await expect(root.locator('.mm-movedetail .mm-desc')).not.toBeEmpty();
  await shot('summary-ribbon');
  await closeAll();
  expect(errors).toEqual([]);
});

test('the Pokédex: the list with the ROM caught mark, an entry, its AREA, CRY and SIZE screens, the search', async () => {
  test.setTimeout(120_000);
  await page.evaluate(() => {
    const d = window.openSinnohApp!.game.state.pokedex;
    d.obtained = true;
    for (const s of ['SPECIES_STARLY', 'SPECIES_BIDOOF', 'SPECIES_SHINX', 'SPECIES_PIPLUP', 'SPECIES_KRICKETOT']) {
      if (!d.seen.includes(`platinum:${s}` as never)) d.seen.push(`platinum:${s}` as never);
      if (s !== 'SPECIES_KRICKETOT' && !d.caught.includes(`platinum:${s}` as never)) d.caught.push(`platinum:${s}` as never);
    }
  });
  await entry('pokedex');
  const root = page.locator('[data-screen="pokedex"]');
  await expect(root).toHaveClass(/mm-dex-list/);
  await expect.poll(() => root.locator('.mm-dexrow .mm-caught canvas').count()).toBeGreaterThanOrEqual(4);
  await shot('dex');
  // Starly: a tap selects it, its picture opens its entry.
  const starly = root.locator('.mm-dexrow[data-species="platinum:SPECIES_STARLY"]');
  await tap(starly);
  await expect(starly).toHaveClass(/is-cursor/);
  await tap(root.locator('[data-tap="open"]'));
  await expect(root).toHaveClass(/mm-dex-entry/);
  await expect(root.locator('.mm-plate .mm-type canvas')).toHaveCount(2);
  await expect(root.locator('.mm-page .mm-desc')).not.toBeEmpty();
  await shot('dex-entry');
  const body = root.locator('.mm-page');
  const pager = await paged(root);
  for (const id of ['area', 'cry', 'size']) {
    await expect(async () => {
      await tap(pager ? root.locator('.mm-pagestep').last() : root.locator('.mm-tab').nth(['info', 'area', 'cry', 'size'].indexOf(id)));
      await expect(body).toHaveAttribute('data-page', id, { timeout: 1000 });
    }).toPass();
    await expect(root.locator('.mm-dexboard .dex-board')).toHaveCount(1);
    if (id !== 'cry') await expect(root.locator('.mm-dexboard canvas.dex-map')).toHaveCount(1);
    if (id === 'cry') {
      // The machine: LOOP under a finger, and the ball held on its lower half bends the cry until it is let go.
      const cry = () => page.evaluate(() => (window.openSinnohApp!.game.app() as unknown as PokedexEntryView).cry!);
      await tap(root.locator('[data-tap="cry:loop"]'));
      await expect.poll(async () => (await cry()).loop).toBe(true);
      const ball = (await root.locator('.dex-cry-ball').boundingBox())!;
      await page.mouse.move(ball.x + ball.width * 0.4, ball.y + ball.height * 0.85);
      await page.mouse.down();
      await expect.poll(async () => (await cry()).ball?.low).toBe(true);
      await page.mouse.up();
      await expect.poll(async () => (await cry()).ball).toBeNull();
    }
    await shot(`dex-${id}`);
  }
  // Up and down step to the next species the list has seen, as on the DS.
  const number = await root.locator('.os-tab .t').textContent();
  await page.keyboard.press('ArrowDown');
  await expect(root.locator('.os-tab .t')).not.toHaveText(number!);
  await tap(root.locator('.os-foot [data-tap="back"]'));
  await expect(root).toHaveClass(/mm-dex-list/);
  await tap(root.locator('.os-foot [data-tap="search"]'));
  await expect(root).toHaveClass(/mm-dex-search/);
  await shot('dex-search');
  await closeAll();
  expect(errors).toEqual([]);
});

test('the PC: the ROM icons, front picture, types and marks; the d-pad on the grid and the party', async () => {
  test.setTimeout(120_000);
  const state = (await page.evaluate(() => window.openSinnohApp!.game.state)) as GameState;
  const boxed = [setupPokemon(state, registries, 0, 'platinum:SPECIES_BUDEW' as Id, 8), setupPokemon(state, registries, 1, 'platinum:SPECIES_KRICKETOT' as Id, 5)];
  boxed[0]!.markings = 0b100101;
  boxed[1]!.heldItem = 'platinum:ITEM_POTION' as Id;
  boxed[1]!.nickname = 'M'.repeat(10);
  await page.evaluate((boxed) => {
    const g = window.openSinnohApp!.game;
    g.state.boxes[0]!.slots[0] = boxed[0]!;
    g.state.boxes[0]!.slots[8] = boxed[1]!;
    // The PC of Jubilife's Pokémon Center, from the tile in front of it (back to Route 202 for the battle after).
    g.world.warp('platinum:MAP_HEADER_JUBILIFE_CITY_POKECENTER_1F' as never, 12, 4, 'up');
  }, boxed);
  await page.waitForFunction(() => window.openSinnohApp!.game.state.player.zone === 'platinum:MAP_HEADER_JUBILIFE_CITY_POKECENTER_1F' && !window.openSinnohApp!.sceneLoading() && !window.openSinnohApp!.game.scripts.running(), undefined, { timeout: 60_000 });
  // The PC's own menus (the field's): SOMEONE'S PC, then MOVE POKéMON.
  const wanted = [romText('MenuEntries_Text_PC_SomeonesPC'), romText('MenuEntries_Text_PC_MovePokemon')];
  // Out of the warp's fade-in, which takes no press; then each press waits for what the last one changed.
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  let shown = '';
  for (;;) {
    // What the PC shows once it has stood for 5 ticks (a menu takes no input in its first ones), and the key from there.
    const next = await page.evaluate(
      async ({ wanted, before }) => {
        const app = window.openSinnohApp!;
        const now = () => {
          const { menu, message } = app.game.scripts.view();
          return JSON.stringify([app.game.scripts.running(), app.game.app()?.app, menu?.entries, menu?.cursor, message?.text, message?.waitingForInput]);
        };
        for (let shown = now(), since = app.ticks; shown === before || app.ticks < since + 5; ) {
          await new Promise(requestAnimationFrame);
          if (now() === shown) continue;
          shown = now();
          since = app.ticks;
        }
        const { menu, message } = app.game.scripts.view();
        const at = menu ? menu.entries.findIndex((e) => wanted.includes(e)) : -1;
        const key = menu ? (at < 0 ? 'none' : at === menu.cursor ? 'KeyZ' : 'ArrowDown') : message?.waitingForInput || !app.game.scripts.running() ? 'KeyZ' : 'wait';
        return { shown: now(), key: app.game.app()?.app === 'storage' ? 'open' : key };
      },
      { wanted, before: shown },
    );
    shown = next.shown;
    if (next.key === 'open') break;
    expect(next.key).not.toBe('none');
    if (next.key !== 'wait') await page.keyboard.press(next.key);
  }
  const root = page.locator('[data-screen="storage"]');
  await expect(root).toHaveClass(/mm-pc/);
  await expect.poll(() => root.locator('.mm-box .mm-cell.filled .mon-icon-sprite').evaluateAll((e) => e.filter((n) => (n as HTMLElement).style.backgroundImage.startsWith('url(')).length)).toBe(2);
  await expect(root.locator('.mm-boxparty .mm-cell.filled')).toHaveCount(5);
  await expect(root.locator('.mm-plate .mm-type canvas')).toHaveCount(2);
  await expect(root.locator('.mm-right .mm-marks canvas')).toHaveCount(6);
  await expect(root.locator('.mm-right .mm-marks')).toHaveAttribute('aria-label', /, .*, /);
  if (await root.locator('.mm-right .mm-pic canvas').count()) {
    const painted = () => root.locator('.mm-right .mm-pic canvas').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v) => v > 0));
    await expect.poll(painted).toBe(true);
  }
  await shot('pc');
  const cursor = () => page.evaluate(() => (window.openSinnohApp!.game.app() as { area: string; cursor: number }).cursor);
  for (const [key, at] of [['ArrowDown', 6], ['ArrowRight', 7], ['ArrowRight', 8]] as const) {
    await page.keyboard.press(key);
    await expect.poll(cursor).toBe(at);
  }
  await expect(root.locator('.mm-right')).toContainText(spokenText(registries.species.get('platinum:SPECIES_KRICKETOT' as Id)!.name));
  await expect(root.locator('.mm-right')).toContainText(itemName('ITEM_POTION'));
  await tap(root.locator('[data-tap="slot:8"]'));
  await expect(root.locator('.mm-prompt')).toBeVisible();
  await shot('pc-actions');
  await page.keyboard.press('KeyX');
  await expect(root.locator('.mm-prompt')).toHaveCount(0);
  // Every word whole at every size: the widest nickname and its species, the filter's rows, the box list's names.
  const room = page.viewportSize()!;
  const whole = async (what: string) => {
    for (const [width, height] of test.info().project.name === 'phone' ? [[375, 812], [844, 390], [667, 375]] : [[820, 1180], [1024, 768], [1280, 720], [1920, 1080]]) {
      await page.setViewportSize({ width: width!, height: height! });
      await settle(page);
      const cut = await root.evaluate((e) => {
        const off = (n: HTMLElement) => {
          const [word, box] = [n.getBoundingClientRect(), n.closest('.mm-boxpick, .mm-markrow')?.getBoundingClientRect()];
          return !!box && (word.right > box.right + 1 || word.bottom > box.bottom + 1);
        };
        const words = [...e.querySelectorAll<HTMLElement>('.lab, .mm-species')].filter((n) => n.offsetParent);
        return words.filter((n) => n.scrollWidth > n.clientWidth + 1 || off(n)).map((n) => n.textContent);
      });
      expect(cut, `${what} at ${width}x${height}`).toEqual([]);
      // The preview's parts stand under each other: the marks clear of the facts.
      const over = await root.evaluate((e) => {
        const [marks, facts] = ['.mm-right .mm-marks', '.mm-right .mm-kv'].map((q) => e.querySelector(q)?.getBoundingClientRect());
        return !!marks?.height && !!facts?.height && marks.bottom > facts.top + 1 && marks.top < facts.bottom - 1;
      });
      expect(over, `the marks over the facts, ${what} at ${width}x${height}`).toBe(false);
    }
    await page.setViewportSize(room);
    await settle(page);
  };
  await whole('the preview');
  await tap(root.locator('[data-tap="filter"]'));
  await expect(root.locator('.mm-markrow')).toHaveCount(8);
  await whole('the filter');
  await page.keyboard.press('KeyX');
  await expect(root.locator('.mm-markrow')).toHaveCount(0);
  await tap(root.locator('[data-tap="header"]'));
  await tap(root.locator('.mm-prompt .os-item').first());
  await expect(root.locator('.mm-boxpick')).toHaveCount(18);
  await whole('the box list');
  await page.keyboard.press('KeyX');
  await expect(root.locator('.mm-boxpick')).toHaveCount(0);
  await tap(root.locator('[data-tap="party:1"]'));
  await expect(root.locator('.mm-prompt')).toBeVisible();
  await page.keyboard.press('KeyX');
  await tap(root.locator('.os-foot [data-tap="close"]'));
  await tap(root.locator('[data-tap="yes"]'));
  await expect(root).toHaveCount(0);
  // The PC's menu and its goodbye, then back to the route's grass.
  await expect(async () => {
    await page.keyboard.press('KeyX');
    expect(await page.evaluate(() => window.openSinnohApp!.game.scripts.running())).toBe(false);
  }).toPass();
  await page.evaluate(() => window.openSinnohApp!.game.world.warp('platinum:MAP_HEADER_ROUTE_202' as never, 178, 827, 'up'));
  await page.waitForFunction(() => window.openSinnohApp!.game.state.player.zone === 'platinum:MAP_HEADER_ROUTE_202' && !window.openSinnohApp!.sceneLoading() && !window.openSinnohApp!.game.scripts.running(), undefined, { timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('a battle opens the Modern bag and party; the battle itself stays the original', async () => {
  test.setTimeout(240_000);
  // The grass by the route's start, up and down until something appears.
  await fastForward(page, () =>
    expect(async () => {
      for (const code of ['ArrowUp', 'ArrowDown']) {
        if (await page.evaluate(() => window.openSinnohApp!.game.inBattle())) break;
        await walk(page, code, 72);
      }
      expect(await page.evaluate(() => window.openSinnohApp!.game.battle?.view().prompt?.kind)).toBe('command');
    }).toPass({ timeout: 180_000, intervals: [100] }),
  );
  await expect(page.locator('.battle-card .bc-button.is-cursor')).toBeVisible();
  await tap(page.locator('.battle-card .bc-button', { hasText: registries.texts.get('platinum:BattleStrings_Text_Bag' as Id)!.text }));
  const bag = page.locator('[data-screen="bag"]');
  await expect(bag).toHaveClass(/mm-battle/);
  await expect(bag.locator('.os-rail [role="tab"]')).toHaveCount(4);
  // Each pocket has its own icon (HP/PP RESTORE and STATUS HEALERS are both medicine).
  expect(new Set(await bag.locator('.os-rail [role="tab"] svg').evaluateAll((icons) => icons.map((e) => e.innerHTML))).size).toBe(4);
  await expect(bag.locator('.mm-bagrow').first()).toContainText(itemName('ITEM_POTION'));
  await shot('battle-bag');
  await tap(bag.locator('.mm-bagrow').first());
  const party = page.locator('[data-screen="party"]');
  await expect(party).toHaveClass(/mm-battle/);
  await shot('battle-party');
  expect(errors).toEqual([]);
});
