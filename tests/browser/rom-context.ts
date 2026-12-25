/** Read-only imported files shared by a worker's browser; games and pages remain independent. */
import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { seedRomImport } from './seed.ts';
import { SETUP_DONE } from './intro.ts';

const contexts = new WeakMap<Browser, Map<string, Promise<BrowserContext>>>();

/** The browser owns this context's lifetime. Callers close their pages, not this context. */
export function romContext(browser: Browser, use: BrowserContextOptions): Promise<BrowserContext> {
  const options: BrowserContextOptions = {
    baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch,
    isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor, acceptDownloads: true,
  };
  const key = JSON.stringify(options);
  let cache = contexts.get(browser);
  if (!cache) contexts.set(browser, (cache = new Map()));
  let pending = cache.get(key);
  if (!pending) {
    pending = (async () => {
      const context = await browser.newContext(options);
      try {
        const seed = await context.newPage();
        const started = Date.now();
        await seedRomImport(seed);
        await seed.close();
        console.log(`ROM browser store seeded in ${Date.now() - started} ms (${use.viewport?.width}×${use.viewport?.height})`);
        return context;
      } catch (error) {
        await context.close();
        throw error;
      }
    })();
    cache.set(key, pending);
  }
  return pending;
}

/** Pages that let go of the save database when another page clears it: the worker's shared one (`replayPage`). */
const stepsAside = new WeakSet<Page>();

/**
 * Match a fresh device without rewriting the immutable imported files. A page that was just closed can still be letting go
 * of its save database: the delete goes through as soon as it has. A page that is still open is a spec that did not close it.
 */
export async function resetRomDevice(page: Page): Promise<void> {
  await page.goto('/__opensinnoh/packs.json');
  const open = page.context().pages().filter((p) => p !== page && !stepsAside.has(p)).map((p) => p.url());
  await page.evaluate(async ({ entries, open }) => {
    localStorage.clear();
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('lantern-nds-saves');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => open.length && reject(new Error(`A page of the ROM test before is still open: ${open.join(', ')}`));
    });
  }, { entries: SETUP_DONE, open });
}

export async function freshRomPage(browser: Browser, use: BrowserContextOptions): Promise<Page> {
  const page = await (await romContext(browser, use)).newPage();
  try {
    await resetRomDevice(page);
    return page;
  } catch (error) {
    await page.close();
    throw error;
  }
}

type RestingWindow = Window & { restFrames?(on: boolean): void };
const rest = (page: Page, on: boolean): Promise<void> => page.evaluate((on) => (window as RestingWindow).restFrames!(on), on);

/** Stops the shared page's drawing until a spec asks for it again: it drew 120 frames a second beside the worker's other specs. */
export async function restReplayPage(): Promise<void> {
  // A page that failed to open, or closed with its failed test, has nothing to rest.
  await shared?.page.then((p) => rest(p, true)).catch(() => undefined);
}

let shared: { key: string; page: Promise<Page> } | null = null;

/**
 * A page at `/?replay` with the game ready, kept across tests for the worker's lifetime. In parallel mode Playwright
 * runs a file's `beforeAll` before each test (each test is its own group), and opening the game every time cost about
 * as much as the tests that ran on it. Specs that pass the same `group` share the page: each of their tests starts its
 * own game (a reset, or a replay's setup lines). A worker keeps one page: asking for another group or other options
 * closes it. A failed test ends the worker, so the next test starts on a new page. Callers attach their listeners per
 * test and never close the page; they let it rest (`restReplayPage`) after their tests.
 */
export function replayPage(browser: Browser, use: BrowserContextOptions, group: string): Promise<Page> {
  const key = JSON.stringify([group, use]);
  if (shared?.key === key) {
    const { page } = shared;
    return page.then(async (p) => (await rest(p, false), p));
  }
  const previous = shared?.page;
  const page = (async () => {
    // A page that failed to open has already failed its test.
    await previous?.then((p) => p.close(), () => undefined);
    const page = await (await romContext(browser, use)).newPage();
    await page.addInitScript(() => {
      const w = window as RestingWindow;
      const frame = window.requestAnimationFrame.bind(window);
      let resting = false;
      let waiting: FrameRequestCallback[] = [];
      window.requestAnimationFrame = (f) => (resting ? waiting.push(f) && 0 : frame(f));
      w.restFrames = (on) => {
        resting = on;
        if (on) return;
        for (const f of waiting) frame(f);
        waiting = [];
      };
      // The game keeps its save database open for as long as its page lives, and this page stays while the worker's next
      // specs clear it (`resetRomDevice`): it lets go when they do. The game opens it again when it next needs it.
      const open = indexedDB.open.bind(indexedDB);
      indexedDB.open = (...args) => {
        const request = open(...args);
        request.addEventListener('success', () => request.result.addEventListener('versionchange', () => request.result.close()));
        return request;
      };
    });
    stepsAside.add(page);
    await resetRomDevice(page);
    await page.goto('/?replay');
    await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
    return page;
  })();
  shared = { key, page };
  page.catch(() => {
    if (shared?.page === page) shared = null;
  });
  return page;
}
