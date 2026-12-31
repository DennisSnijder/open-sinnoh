/**
 * The installed-app side, on the browser-test build with its service worker on (`?sw`; the app
 * registers it only when asked here): the manifest (id, shortcut, screenshots that exist at the sizes they
 * claim, icons), the whole build cached at install, a new version that waits instead of replacing a running
 * session and then takes over on "Restart to update" (at the title, and from Options › Data in a game), and the
 * browser's install prompt on the ROM page and in Options › Data. The offline relaunch to CONTINUE needs the
 * ROM import: pwa.rom.spec.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { VERSIONS } from '../../packages/app/src/import-kind.ts';
import { announce, type Upgrade } from '../../packages/app/src/import-upgrades.ts';
import { fastOpening, skipSetup } from './intro.ts';
import { inWebKit } from './engine.ts';
import { cartridge, keepInBrowser } from './kept.ts';

const OUT = join(process.env.OPENSINNOH_TEST_SHARD ? `test-artifacts/shard-${process.env.OPENSINNOH_TEST_SHARD}` : 'test-artifacts', 'browser-build');
const SW_FILE = join(OUT, 'sw.js');
let ORIGINAL_SW = '';
/** The build's own list and id, as the built `sw.js` carries them. */
let BUILD: { id: string; urls: string[]; demo: { root: string; urls: string[] }; importers: ReturnType<typeof announce> };

test.describe.configure({ mode: 'serial' });
test.beforeAll(({ browserName: _ }, info) => {
  if (info.project.name !== 'desktop') return;
  ORIGINAL_SW = readFileSync(SW_FILE, 'utf8');
  BUILD = JSON.parse(/const BUILD = (\{.*\});/.exec(ORIGINAL_SW)![1]!);
});
test.beforeEach(({ browserName: _ }, info) => test.skip(info.project.name !== 'desktop', 'one project: the specs edit the served sw.js and share its build'));
test.afterEach(({ browserName: _ }, info) => info.project.name === 'desktop' && writeFileSync(SW_FILE, ORIGINAL_SW));

/** The demo's file list, which a stale build asks for and a newer deploy no longer has. */
const DEMO_LIST = /\/demo\/[^/]+\/files\.json(?:\?|$)/;

/**
 * Answers the demo's file list with a 404 while `allow` is false. The service worker fetches that list itself, so the
 * route is on the context. A page that is navigating cannot be asked: the restart is under way, and the request goes through.
 */
async function blockDemoList(page: Page, allow: () => Promise<boolean>): Promise<void> {
  await page.context().route(DEMO_LIST, async (route) => {
    if (await allow().catch(() => true)) return route.continue();
    return route.fulfill({ status: 404, body: 'gone' });
  });
}

/** The page registered the worker and it is active (and caches are filled: install finished). */
async function swActive(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let i = 0; i < 400 && !(await navigator.serviceWorker.getRegistration('/'))?.active; i++) await new Promise((r) => setTimeout(r, 50));
  });
  expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/'))?.active)).toBe(true);
}

const cacheNames = (page: Page) => page.evaluate(() => caches.keys());

/** A page the worker controls (a later visit): a new version waits behind it. The first visit's page is not controlled and a new version takes over at once. */
async function controlled(page: Page): Promise<void> {
  await swActive(page);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Deploys "a new version": the served sw.js changes by its build id, and by its Platinum importer's version when that is new, with its upgrade `steps`. */
function deployNewVersion(platinum = VERSIONS.platinum, steps: Upgrade[] = []): string {
  const id = `${BUILD.id}-next`;
  writeFileSync(SW_FILE, ORIGINAL_SW.replace(/const BUILD = \{.*\};/, () => `const BUILD = ${JSON.stringify({ ...BUILD, id, importers: announce({ ...VERSIONS, platinum }, steps) })};`));
  return id;
}

test.describe('the manifest', () => {
  test('has an id, a Continue shortcut, icons and screenshots that exist at the sizes they claim', async ({ page, request }) => {
    const res = await request.get('/manifest.webmanifest');
    const m = (await res.json()) as {
      id: string;
      start_url: string;
      display: string;
      orientation: string;
      shortcuts: { name: string; url: string; icons: { src: string }[] }[];
      icons: { src: string; sizes: string; purpose?: string }[];
      screenshots: { src: string; sizes: string; type: string; form_factor: string }[];
    };
    expect(m).toMatchObject({ id: '/', start_url: '/', display: 'standalone', orientation: 'any' });
    expect(m.shortcuts.map((s) => [s.name, s.url])).toEqual([['Continue', '/?continue']]);
    expect(m.icons.some((i) => i.purpose === 'maskable')).toBe(true);
    for (const file of [...m.icons.map((i) => i.src), ...m.shortcuts.flatMap((s) => s.icons.map((i) => i.src))]) expect((await request.get(file)).ok(), file).toBe(true);
    expect(m.screenshots.map((s) => s.form_factor).sort()).toEqual(['narrow', 'wide']);
    for (const s of m.screenshots) {
      const png = await (await request.get(s.src)).body();
      // A PNG's IHDR: width and height, big-endian, at bytes 16 and 20.
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, `${s.src} is the size it claims`).toBe(s.sizes);
    }
    await page.goto('/');
    expect(await page.locator('link[rel="manifest"]').getAttribute('href')).toBe('/manifest.webmanifest');
  });
});

test('the install caches the whole build: every file the worker lists, none of the maps or store screenshots', async ({ page }) => {
  await page.goto('/?sw');
  await swActive(page);
  expect(BUILD.urls).toContain('/');
  expect(BUILD.urls.filter((u) => u.startsWith('/screenshots/') || u.endsWith('.map') || u === '/sw.js' || u.startsWith('/demo/'))).toEqual([]);
  expect(BUILD.urls.length).toBeGreaterThan(20);
  await expect.poll(() => cacheNames(page)).toEqual([`opensinnoh-build-${BUILD.id}`]);
  const cached = await page.evaluate(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname), `opensinnoh-build-${BUILD.id}`);
  expect(cached.sort()).toEqual([...BUILD.urls].sort());
});

test('the licences open as their own page once the worker runs, not as the game', async ({ page }) => {
  await skipSetup(page);
  await page.goto('/?sw');
  await controlled(page);
  await page.goto('/third-party-notices.txt');
  await expect(page.locator('body')).toContainText('three');
  await expect(page.locator('#main-canvas')).toHaveCount(0);
});

test('the demo is cached apart, once played: all of its files, for offline play; the ROM page alone caches none', async ({ page }) => {
  await page.goto('/?sw');
  await controlled(page);
  expect(await cacheNames(page)).toEqual([`opensinnoh-build-${BUILD.id}`]);
  expect(BUILD.demo.urls).toContain(`${BUILD.demo.root}files.json`);
  await page.goto('/?demo&sw');
  const demoCache = `opensinnoh-demo-${BUILD.demo.root.split('/')[2]}`;
  await expect.poll(() => cacheNames(page), { timeout: 20_000 }).toEqual([`opensinnoh-build-${BUILD.id}`, demoCache]);
  const cached = () => page.evaluate(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname).sort(), demoCache);
  await expect.poll(cached, { timeout: 20_000 }).toEqual([...BUILD.demo.urls].sort());
});

test('a new version waits: it never takes over a running session, and "Restart to update" at the title takes it', async ({ page }) => {
  await skipSetup(page);
  await page.goto('/?packs=fixture&title&sw');
  await controlled(page);
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(page.locator('#update-toast')).toHaveCount(0);
  const next = deployNewVersion();
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))!.update());
  // Installed and waiting, and offered at the title.
  await expect(page.locator('#update-toast')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#update-toast')).toContainText('Restart to update');
  // No import on this device, and the same importer: nothing about a ROM.
  await expect(page.locator('#update-toast')).not.toContainText('ROM');
  await expect.poll(() => cacheNames(page)).toEqual([`opensinnoh-build-${BUILD.id}`, `opensinnoh-build-${next}`]);
  // It waits: a second later the old worker still runs (no skipWaiting).
  await page.waitForTimeout(1500);
  expect(await page.evaluate(async () => { const r = (await navigator.serviceWorker.getRegistration('/'))!; return [!!r.waiting, !!r.installing, r.active!.state]; })).toEqual([true, false, 'activated']);
  expect(await page.evaluate(() => window.openSinnohTitle !== undefined)).toBe(true);
  // Restart: the new version takes over and the page reloads into it; the old build's cache goes.
  await page.getByRole('button', { name: 'Restart to update' }).click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect.poll(() => cacheNames(page)).toEqual([`opensinnoh-build-${next}`]);
  await expect(page.locator('#update-toast')).toHaveCount(0);
});

/** Stops the game with an error, as a fault in it would. */
async function crashGame(page: Page): Promise<void> {
  await page.waitForFunction(() => !!window.openSinnohApp);
  await page.evaluate(() => {
    window.openSinnohApp!.game.step = () => {
      throw new Error('test crash');
    };
  });
  await expect(page.locator('.crash')).toBeVisible();
}

for (const when of ['before', 'after'] as const)
  test(`a crash with a new version that came ${when} it: the crash screen restarts into that one`, async ({ page }) => {
    await skipSetup(page);
    await page.goto('/?packs=fixture&sw');
    await controlled(page);
    const deploy = async () => {
      const next = deployNewVersion();
      await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))!.update());
      await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/'))!.waiting), { timeout: 20_000 }).toBe(true);
      return next;
    };
    let next = when === 'before' ? await deploy() : '';
    await crashGame(page);
    if (when === 'after') {
      await expect(page.locator('.crash-reload')).toHaveText('Reload');
      next = await deploy();
    }
    await expect(page.locator('.crash-reload')).toHaveText('Restart to update');
    await expect(page.locator('.crash-reload')).toBeFocused();
    await expect(page.locator('.crash-update')).toHaveText('A new version of OpenSinnoh is ready.');
    await page.screenshot({ path: `test-artifacts/pwa/crash-update-${when}.png` });
    await page.keyboard.press('Enter');
    await expect(page.locator('.crash')).toHaveCount(0);
    await page.waitForFunction(() => !!window.openSinnohApp);
    await expect.poll(() => cacheNames(page)).toEqual([`opensinnoh-build-${next}`]);
  });

test('a stale demo folder restarts once into the waiting version', async ({ page }) => {
  await skipSetup(page);
  await page.goto('/?sw');
  await controlled(page);
  const next = deployNewVersion();
  // The first start has not restarted yet: its file list is gone. Once the restart is recorded, the list is served.
  let restarted = false;
  await blockDemoList(page, async () => (restarted ||= await page.evaluate(() => sessionStorage.getItem('opensinnoh:stale-build') === '1')));
  await page.goto('/?demo&sw');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 30_000 });
  await expect(page.locator('.crash')).toHaveCount(0);
  await expect.poll(() => cacheNames(page)).toEqual(expect.arrayContaining([`opensinnoh-build-${next}`]));
  expect(await page.evaluate(() => sessionStorage.getItem('opensinnoh:stale-build'))).toBeNull();
});

test('a stale demo folder that is still gone after the restart shows the crash screen, and does not reload again', async ({ page }) => {
  await skipSetup(page);
  await page.goto('/?sw');
  await controlled(page);
  deployNewVersion();
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))!.update());
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/'))!.waiting), { timeout: 20_000 }).toBe(true);
  await blockDemoList(page, async () => false);
  let navs = 0;
  page.on('framenavigated', (frame) => frame === page.mainFrame() && navs++);
  await page.goto('/?demo&sw');
  await expect(page.locator('.crash')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#crash-title')).toHaveText('OpenSinnoh needs a reload');
  const after = navs;
  await page.waitForTimeout(1500);
  await expect(page.locator('.crash')).toBeVisible();
  expect(navs).toBe(after);
});

test('a crash with a new version that asks for a ROM: the crash screen only reloads', async ({ page }) => {
  await skipSetup(page);
  await page.goto('/?packs=fixture&sw');
  await controlled(page);
  await page.waitForFunction(() => !!window.openSinnohApp);
  await page.evaluate(async (importerVersion) => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as typeof import('../../packages/app/src/store.ts');
    const db = await store.openDb();
    await store.putMeta(db, { key: 'stored', romSha1: 'b'.repeat(40), romName: 'Pokémon Platinum Version (USA)', importerVersion, files: 1, bytes: 1, importedAt: new Date(0).toISOString() });
    db.close();
  }, VERSIONS.platinum);
  deployNewVersion('platinum-next');
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))!.update());
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/'))!.waiting), { timeout: 20_000 }).toBe(true);
  await crashGame(page);
  await page.waitForTimeout(1000);
  await expect(page.locator('.crash-reload')).toHaveText('Reload');
  await expect(page.locator('.crash-update')).toHaveCount(0);
});

test('an update whose importer changed says before the restart that the stored game needs its ROM again', async ({ page }) => {
  expect(BUILD.importers).toEqual(announce(VERSIONS));
  await skipSetup(page);
  await page.goto('/?packs=fixture&title&sw');
  await controlled(page);
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await page.evaluate(async (importerVersion) => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as typeof import('../../packages/app/src/store.ts');
    const db = await store.openDb();
    await store.putMeta(db, { key: 'stored', romSha1: 'b'.repeat(40), romName: 'Pokémon Platinum Version (USA)', importerVersion, files: 1, bytes: 1, importedAt: new Date(0).toISOString() });
    db.close();
  }, VERSIONS.platinum);
  deployNewVersion('platinum-next');
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))!.update());
  const toast = page.locator('#update-toast');
  await expect(toast).toContainText('It needs your Pokémon Platinum ROM again, so have the file ready first.', { timeout: 20_000 });
  await page.screenshot({ path: 'test-artifacts/pwa/update-needs-rom.png' });
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(toast).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'test-artifacts/pwa/update-needs-rom-phone.png' });
});

test('an update that upgrades the stored game itself says nothing of a ROM', async ({ page }) => {
  await skipSetup(page);
  await page.goto('/?packs=fixture&title&sw');
  await controlled(page);
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await page.evaluate(async (importerVersion) => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as typeof import('../../packages/app/src/store.ts');
    const db = await store.openDb();
    await store.putMeta(db, { key: 'stored', romSha1: 'b'.repeat(40), romName: 'Pokémon Platinum Version (USA)', importerVersion, files: 1, bytes: 1, importedAt: new Date(0).toISOString() });
    db.close();
  }, VERSIONS.platinum);
  deployNewVersion('platinum-next', [{ from: VERSIONS.platinum, to: 'platinum-next', rom: false }]);
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))!.update());
  const toast = page.locator('#update-toast');
  await expect(toast).toContainText('A new version of OpenSinnoh is ready.', { timeout: 20_000 });
  await expect(toast.locator('.update-why')).toHaveCount(0);
});

test('with the ROM kept, the update says that it converts the game by itself', async ({ page }) => {
  test.skip(inWebKit(page), 'a private window in WebKit keeps no ROM (kept.ts)');
  await skipSetup(page);
  const { sha1 } = await keepInBrowser(page, cartridge('kept'));
  await page.goto('/?packs=fixture&title&sw');
  await controlled(page);
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await page.evaluate(
    async ({ importerVersion, romSha1 }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as typeof import('../../packages/app/src/store.ts');
      const db = await store.openDb();
      await store.putMeta(db, { key: 'stored', romSha1, romName: 'Pokémon Platinum Version (USA)', importerVersion, files: 1, bytes: 1, importedAt: new Date(0).toISOString() });
      db.close();
    },
    { importerVersion: VERSIONS.platinum, romSha1: sha1 },
  );
  deployNewVersion('platinum-next');
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))!.update());
  const toast = page.locator('#update-toast');
  await expect(toast).toContainText('prepares your game again by itself', { timeout: 20_000 });
  await expect(toast).toContainText('You do not need your ROM file');
  await page.screenshot({ path: 'test-artifacts/pwa/update-converts.png' });
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(toast).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'test-artifacts/pwa/update-converts-phone.png' });
});

test('the update toast stands clear of PRESS START and the main menu, waits behind OPTIONS, and stays away once dismissed until the page opens again', async ({ page }) => {
  await skipSetup(page);
  await page.goto('/?packs=fixture&title&sw');
  await controlled(page);
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked);
  deployNewVersion();
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))!.update());
  const toast = page.locator('#update-toast .update-toast');
  await expect(toast).toBeVisible({ timeout: 20_000 });
  const apart = (from: string) => page.evaluate((from) => {
    const [a, b] = ['.update-toast', from].map((s) => document.querySelector(s)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    return (a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom) && a.left >= 0 && a.top >= 0 && a.right <= innerWidth && a.bottom <= innerHeight;
  }, from);
  for (const [width, height] of [[390, 844], [844, 390], [1280, 720]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => apart('.title-prompt'), `PRESS START, ${width}×${height}`).toBe(true);
  }
  await page.locator('#title').click({ position: { x: 640, y: 100 } });
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  // Beside the menu's windows, or away while they are open.
  for (const [width, height] of [[390, 844], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await expect(toast).toBeHidden();
  }
  for (const [width, height] of [[1100, 640], [1280, 720]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => apart('.tm-list'), `the menu, ${width}×${height}`).toBe(true);
  }
  await page.locator('.tm-options').click();
  await expect(page.locator('[data-screen="options"]')).toBeVisible();
  await expect(toast).toBeHidden();
  await page.locator('[data-screen="options"] .options-close').click();
  await expect(toast).toBeVisible();
  // Its buttons take the keyboard, and the menu under it does not.
  await toast.getByRole('button', { name: 'Dismiss' }).focus();
  await page.keyboard.press('Enter');
  await expect(toast).toHaveCount(0);
  await expect(page.locator('.tm-list')).toBeVisible();
  expect(await page.evaluate(() => window.openSinnohTitle!.phase)).toBe('menu');
  await page.keyboard.press('KeyX');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await page.waitForTimeout(500);
  await expect(toast).toHaveCount(0);
  await page.reload();
  await expect(toast).toBeVisible({ timeout: 20_000 });
});

test('in a game there is no update toast; Options › Data offers the restart, which asks first', async ({ page }) => {
  await fastOpening(page);
  await page.goto('/?packs=fixture&sw');
  await controlled(page);
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  const next = deployNewVersion();
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration('/'))!.update());
  await expect.poll(() => cacheNames(page), { timeout: 20_000 }).toEqual([`opensinnoh-build-${BUILD.id}`, `opensinnoh-build-${next}`]);
  await page.waitForTimeout(500);
  await expect(page.locator('#update-toast')).toHaveCount(0);
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
  await page.getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="options"]').click();
  const tab = page.locator('[data-screen="options"] [data-section="data"]');
  await expect(async () => {
    await tab.click({ timeout: 3000 });
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
  }).toPass();
  await page.locator('[data-screen="options"] [data-setting="update"] .options-value').click();
  // The game is mid-play: it asks before it restarts (the system's dialog, not a native one).
  await expect(page.getByRole('alertdialog')).toContainText('Restart to update?');
  // The question is ours alone: the browser does not ask again as the page opens anew (leave-guard.ts).
  const native: string[] = [];
  page.on('dialog', (d) => (native.push(d.type()), void d.accept()));
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 30_000 });
  await expect.poll(() => cacheNames(page)).toEqual([`opensinnoh-build-${next}`]);
  expect(native).toEqual([]);
});

test.describe('the install prompt', () => {
  /** Chromium's `beforeinstallprompt`, as the browser fires it. */
  const offerInstall = (page: Page) =>
    page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
      e.prompt = async () => void ((window as unknown as { __prompted: number }).__prompted = ((window as unknown as { __prompted?: number }).__prompted ?? 0) + 1);
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      dispatchEvent(e);
      return e.defaultPrevented;
    });
  const prompted = (page: Page) => page.evaluate(() => (window as unknown as { __prompted?: number }).__prompted ?? 0);

  test('the ROM page shows an install button only once the browser offers it', async ({ page }) => {
    await page.goto('/');
    await page.locator('#picker').waitFor({ state: 'visible' });
    await expect(page.locator('#install-row')).toBeHidden();
    expect(await offerInstall(page)).toBe(true);
    await expect(page.locator('#install-row')).toBeVisible();
    await page.getByRole('button', { name: 'Install the app' }).click();
    await expect.poll(() => prompted(page)).toBe(1);
    await expect(page.locator('#install-row [role="status"]')).toContainText('Installed');
    // A prompt shows once per offer.
    await expect(page.locator('#install-row')).toBeHidden();
  });

  test('Options › Data lists INSTALL APP while the browser offers it', async ({ page }) => {
    await fastOpening(page);
    await page.goto('/?packs=fixture');
    await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
    await page.keyboard.press('KeyZ');
    await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
    await offerInstall(page);
    await page.getByRole('button', { name: 'Start menu', exact: true }).click();
    await page.locator('[data-screen="start-menu"] [data-entry="options"]').click();
    const tab = page.locator('[data-screen="options"] [data-section="data"]');
    await expect(async () => {
      await tab.click({ timeout: 3000 });
      await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
    }).toPass();
    await page.locator('[data-screen="options"] [data-setting="install"] .options-value').click();
    await expect.poll(() => prompted(page)).toBe(1);
  });
});
