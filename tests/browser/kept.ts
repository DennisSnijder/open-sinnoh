/**
 * The kept ROM (packages/app/src/kept-rom.ts) for specs: puts one in the browser's private file storage with the app's own
 * code, in a worker as the app does, and looks for it.
 */
import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { KeptRom } from '../../packages/app/src/kept-rom.ts';

const MODULE = '/__test/kept-rom.js';

/** A generated 128 KB cartridge (its header says so) full of `text`, its end empty as a real one's is. No game in it. */
export function cartridge(text: string): Buffer {
  const image = Buffer.alloc(0x20000, 0xff);
  image.fill(text, 0, 100_000, 'latin1');
  image[0x14] = 0;
  return image;
}

/** Keeps `image` as the ROM with this SHA-1 (another one than its own: a damaged copy). On a page of the app's origin. */
export async function putKept(page: Page, image: Buffer, sha1: string): Promise<void> {
  // The frame's Worker, as a spec may have stood in for the page's (fake-import.ts).
  const why = await page.evaluate(
    async ({ base64, sha1, url }) => {
      const code = `onmessage = async ({ data }) => { const m = await import(data.url); postMessage(await m.keepRom(data.file, { sha1: data.sha1, bytes: m.bytesInUse(new Uint8Array(await data.file.arrayBuffer())) }, 1e9)); };`;
      const frame = document.body.appendChild(document.createElement('iframe'));
      const worker = new (frame.contentWindow as unknown as typeof globalThis).Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), { type: 'module' });
      const answer = await new Promise<string | null>((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data as string | null);
        worker.onerror = (e) => reject(new Error(`kept ROM worker: ${e.message}`));
        worker.postMessage({ url: new URL(url, location.href).href, sha1, file: new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]) });
      });
      worker.terminate();
      frame.remove();
      return answer;
    },
    { base64: image.toString('base64'), sha1, url: MODULE },
  );
  if (why !== null) throw new Error(`the ROM is not kept: ${why}`);
}

/** Keeps `image` in the page's browser, before the app starts. Navigates the page. */
export async function keepInBrowser(page: Page, image: Buffer, sha1 = createHash('sha1').update(image).digest('hex')): Promise<{ sha1: string }> {
  await page.goto('/__opensinnoh/packs.json');
  await putKept(page, image, sha1);
  return { sha1 };
}

/** The ROM this browser keeps. */
export const keptInBrowser = (page: Page): Promise<KeptRom | null> =>
  page.evaluate(async (url) => ((await new Function('u', 'return import(u)')(url)) as typeof import('../../packages/app/src/kept-rom.ts')).findKeptRom(), MODULE);
