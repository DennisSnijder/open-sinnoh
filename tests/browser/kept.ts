/**
 * The kept ROMs (packages/app/src/kept-rom.ts) for specs: puts one in the browser's private file storage with the app's own
 * code, in a worker as the app does, and looks for it.
 */
import { createHash } from 'node:crypto';
import { test as base, type Page } from '@playwright/test';
import type { KeptGame, KeptRom } from '../../packages/app/src/kept-rom.ts';
import { bytesInUse } from '../../packages/app/src/rom-check.ts';

const MODULE = '/__test/kept-rom.js';

/**
 * `test` for specs that keep a ROM. Playwright's contexts are private windows, where WebKit has no private file storage
 * and so keeps none: there it is a context with a profile on disk, as in an ordinary Safari window. That storage is one for
 * all of Playwright's WebKit profiles (the rest is each profile's own), so it is emptied around each test, one at a time.
 */
export const test = base.extend({
  context: async ({ browserName, playwright, context, viewport, hasTouch, isMobile, deviceScaleFactor, userAgent, locale, baseURL }, use, info) => {
    if (browserName !== 'webkit') return use(context);
    info.skip(info.config.workers > 1, 'WebKit profiles share their file storage: --workers=1');
    const own = await playwright.webkit.launchPersistentContext(info.outputPath('profile'), { viewport, hasTouch, isMobile, deviceScaleFactor, userAgent, locale, baseURL });
    const empty = async () => {
      const page = await own.newPage();
      await page.goto('/__opensinnoh/packs.json');
      await page.evaluate(async (url) => {
        const { removeKeptRom } = (await new Function('u', 'return import(u)')(url)) as typeof import('../../packages/app/src/kept-rom.ts');
        await removeKeptRom('platinum');
        await removeKeptRom('heartgold');
      }, MODULE);
      await page.close();
    };
    await empty();
    await use(own);
    await empty();
    await own.close();
  },
});

/** A generated 128 KB cartridge (its header says so) full of `text`, its end empty as a real one's is. No game in it. */
export function cartridge(text: string): Buffer {
  const image = Buffer.alloc(0x20000, 0xff);
  image.fill(text, 0, 100_000, 'latin1');
  image[0x14] = 0;
  return image;
}

/** Keeps `image` as the game's ROM with this SHA-1 (another one than its own: a damaged copy). In a page of its own: a spec may have stood in for the Worker of its page (fake-import.ts). */
export async function putKept(page: Page, image: Buffer, sha1: string, game: KeptGame = 'platinum'): Promise<void> {
  const own = await page.context().newPage();
  await own.goto('/__opensinnoh/packs.json');
  const why = await own.evaluate(
    async ({ base64, sha1, bytes, url, game }) => {
      const code = `onmessage = async ({ data }) => { const m = await import(data.url); postMessage(await m.keepRom(data.file, { game: data.game, sha1: data.sha1, bytes: data.bytes })); };`;
      const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), { type: 'module' });
      return new Promise<string | null>((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data as string | null);
        worker.onerror = (e) => reject(new Error(`kept ROM worker: ${e.message}`));
        worker.postMessage({ url: new URL(url, location.href).href, sha1, bytes, game, file: new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]) });
      });
    },
    { base64: image.toString('base64'), sha1, bytes: bytesInUse(image), url: MODULE, game },
  );
  await own.close();
  if (why !== null) throw new Error(`the ROM is not kept: ${why}`);
}

/** Keeps `image` in the page's browser, before the app starts. Navigates the page. */
export async function keepInBrowser(page: Page, image: Buffer, sha1 = createHash('sha1').update(image).digest('hex')): Promise<{ sha1: string }> {
  await putKept(page, image, sha1);
  await page.goto('/__opensinnoh/packs.json');
  return { sha1 };
}

/** The game's ROM this browser keeps. */
export const keptInBrowser = (page: Page, game: KeptGame = 'platinum'): Promise<KeptRom | null> =>
  page.evaluate(async ({ url, game }) => ((await new Function('u', 'return import(u)')(url)) as typeof import('../../packages/app/src/kept-rom.ts')).findKeptRom(game), { url: MODULE, game });
