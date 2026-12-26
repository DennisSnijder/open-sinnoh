/** What Playwright does through Chromium's DevTools protocol only, and what stands in for it in WebKit (OPENSINNOH_TEST_WEBKIT). */
import type { FileChooser, Page } from '@playwright/test';

export const inWebKit = (page: Page): boolean => page.context().browser()!.browserType().name() === 'webkit';

interface Point {
  x: number;
  y: number;
}

/** The key that goes to the next control. Safari's Tab stops at text fields alone unless its setting says otherwise. */
export const tabKey = (page: Page): string => (inWebKit(page) ? 'Alt+Tab' : 'Tab');

/** One finger held on the page: a real touch in Chromium; in WebKit, which Playwright gives taps only, the pointer events of a mouse. */
export async function finger(page: Page): Promise<{ down(at: Point): Promise<void>; move(to: Point): Promise<void>; up(): Promise<void> }> {
  if (inWebKit(page)) {
    const move = ({ x, y }: Point) => page.mouse.move(x, y);
    return { down: async (at) => (await move(at), page.mouse.down()), move, up: () => page.mouse.up() };
  }
  const cdp = await page.context().newCDPSession(page);
  const send = async (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Point[]) => void (await cdp.send('Input.dispatchTouchEvent', { type, touchPoints }));
  return { down: (at) => send('touchStart', [at]), move: (to) => send('touchMove', [to]), up: () => send('touchEnd', []) };
}

/** Resizes the open page to other screens. WebKit keeps its project's pixel ratio: Playwright sets one per context only. */
export async function screenOf(page: Page): Promise<{ set(screen: { width: number; height: number; dpr: number }, mobile: boolean): Promise<void>; clear(): Promise<void> }> {
  if (inWebKit(page))
    return {
      set: async ({ width, height }) => {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height] as const);
      },
      clear: async () => {},
    };
  const cdp = await page.context().newCDPSession(page);
  return {
    set: async ({ width, height, dpr }, mobile) => {
      await page.setViewportSize({ width, height });
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
      await page.waitForFunction(([w, h, d]) => innerWidth === w && innerHeight === h && devicePixelRatio === d, [width, height, dpr] as const);
    },
    clear: async () => {
      await cdp.send('Emulation.clearDeviceMetricsOverride');
      await cdp.detach();
    },
  };
}

/** `page.waitForEvent('filechooser')`. Playwright's WebKit reports the dialog of `click()` only, not of `showPicker()` (Safari opens both). */
export async function fileChooser(page: Page): Promise<FileChooser> {
  const chooser = page.waitForEvent('filechooser');
  if (inWebKit(page))
    await page.evaluate(() => {
      HTMLInputElement.prototype.showPicker = function () {
        this.click();
      };
    });
  return chooser;
}
