/** Draws contact sheets, and reads small pictures for the single-frame check, on a page of the browser that filmed. */
import { readFileSync, writeFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { GAP, LABEL, sheetLayout, type Box, type Picture } from './frames.ts';

export interface Cell {
  label: string;
  /** PNG files, side by side; null where one film has no frame. */
  pictures: (string | null)[];
  marked?: boolean;
}

/** Wide enough to see what changed, small enough to compare hundreds. */
const SMALL = 64;

async function withPage<T>(browser: Browser, files: readonly string[], use: (page: Page) => Promise<T>): Promise<T> {
  const context = await browser.newContext();
  try {
    await context.addInitScript('globalThis.__name = (f) => f');
    // A page of its own that gets the pictures by number.
    await context.route('http://film.test/**', (route) => {
      const n = new URL(route.request().url()).pathname.slice(1);
      return n ? route.fulfill({ contentType: 'image/png', body: readFileSync(files[Number(n)]!) }) : route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    });
    const page = await context.newPage();
    await page.goto('http://film.test/');
    return await use(page);
  } finally {
    await context.close();
  }
}

/** `across`: a picture's width in CSS pixels, which `controls` (cut out of them all) are in. */
export function smallPictures(browser: Browser, files: readonly string[], across: number, controls: readonly Box[]): Promise<Picture[]> {
  return withPage(browser, files, async (page) => {
    const read = await page.evaluate(
      async ({ count, width, scale, controls }) => {
        const out: { width: number; height: number; pixels: number[] }[] = [];
        for (let i = 0; i < count; i++) {
          const image = await createImageBitmap(await (await fetch(`/${i}`)).blob());
          const height = Math.round((width * image.height) / image.width);
          const g = new OffscreenCanvas(width, height).getContext('2d')!;
          g.imageSmoothingQuality = 'high';
          g.drawImage(image, 0, 0, width, height);
          // A pixel more all round: a button's edge and shadow blend into it.
          for (const c of controls) {
            const [left, top] = [Math.floor(c.x * scale) - 1, Math.floor(c.y * scale) - 1];
            g.clearRect(left, top, Math.ceil((c.x + c.width) * scale) + 1 - left, Math.ceil((c.y + c.height) * scale) + 1 - top);
          }
          out.push({ width, height, pixels: [...g.getImageData(0, 0, width, height).data] });
          image.close();
        }
        return out;
      },
      { count: files.length, width: SMALL, scale: SMALL / across, controls },
    );
    return read;
  });
}

/** `size`: a picture's CSS size. */
export async function drawSheet(browser: Browser, title: string, cells: readonly Cell[], size: { width: number; height: number }, file: string): Promise<void> {
  const files = [...new Set(cells.flatMap((c) => c.pictures.filter((p) => p !== null)))];
  const layout = sheetLayout(cells.length, cells[0]!.pictures.length, size);
  const png = await withPage(browser, files, (page) =>
    page.evaluate(
      async ({ title, cells, layout: l, LABEL, GAP }) => {
        const head = 34;
        const canvas = new OffscreenCanvas(Math.max(l.sheet.width, 420), l.sheet.height + head);
        const g = canvas.getContext('2d')!;
        g.fillStyle = '#16181d';
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.textBaseline = 'middle';
        g.imageSmoothingQuality = 'high';
        g.font = '600 15px system-ui, sans-serif';
        g.fillStyle = '#fff';
        g.fillText(title, GAP, head / 2 + 2, canvas.width - 2 * GAP);
        g.font = '13px ui-monospace, monospace';
        for (const [i, cell] of cells.entries()) {
          const x = GAP + (i % l.columns) * l.cell.width;
          const y = head + Math.floor(i / l.columns) * l.cell.height;
          if (cell.marked) {
            g.fillStyle = '#ff5a36';
            g.fillRect(x - 3, y, l.cell.width - GAP + 6, LABEL + l.height + 3);
          }
          g.fillStyle = cell.marked ? '#000' : '#c8ccd4';
          g.fillText(cell.label, x + 2, y + LABEL / 2, l.cell.width - GAP);
          for (const [n, picture] of cell.pictures.entries()) {
            const left = x + n * (l.width + 2);
            if (picture === null) {
              g.fillStyle = '#2b2e36';
              g.fillRect(left, y + LABEL, l.width, l.height);
              continue;
            }
            const image = await createImageBitmap(await (await fetch(`/${picture}`)).blob());
            g.drawImage(image, left, y + LABEL, l.width, l.height);
            image.close();
          }
        }
        const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
        let text = '';
        for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(text);
      },
      { title, cells: cells.map((c) => ({ ...c, pictures: c.pictures.map((p) => (p === null ? null : files.indexOf(p))) })), layout, LABEL, GAP },
    ),
  );
  writeFileSync(file, Buffer.from(png, 'base64'));
}
