/** The other screens a menu must fit, checked by resizing the open page instead of replaying the way there on each. */
import type { Page, TestInfo } from '@playwright/test';
import { settle } from './settle.ts';

interface Screen {
  width: number;
  height: number;
  dpr: number;
}

const DESKTOPS: Readonly<Record<string, Screen>> = {
  desktop: { width: 1280, height: 720, dpr: 1 },
  mid: { width: 1000, height: 750, dpr: 2 },
  fhd: { width: 1920, height: 1080, dpr: 1 },
  big: { width: 2560, height: 1440, dpr: 1 },
};

// An iPhone in both orientations, a smaller one, and an iPad Air in both.
const TOUCH: Readonly<Record<string, Screen>> = {
  phone: { width: 390, height: 844, dpr: 3 },
  'phone-small': { width: 375, height: 812, dpr: 3 },
  landscape: { width: 844, height: 390, dpr: 3 },
  'landscape-small': { width: 667, height: 375, dpr: 2 },
  tablet: { width: 820, height: 1180, dpr: 2 },
  'tablet-landscape': { width: 1180, height: 820, dpr: 2 },
};

/** Runs `check` on every screen of the project's kind (mouse on `desktop`, touch on `phone`), its own first, and puts its own back. */
export async function onEveryScreen(page: Page, info: TestInfo, check: (screen: string) => Promise<void>): Promise<void> {
  const own = info.project.name;
  const mobile = own === 'phone';
  const screens = mobile ? TOUCH : DESKTOPS;
  if (!(own in screens)) throw new Error(`no screens for the project ${own}`);
  await settle(page);
  await check(own);
  const cdp = await page.context().newCDPSession(page);
  const show = async ({ width, height, dpr }: Screen) => {
    await page.setViewportSize({ width, height });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
    await page.waitForFunction(([w, h, d]) => innerWidth === w && innerHeight === h && devicePixelRatio === d, [width, height, dpr] as const);
    await settle(page);
  };
  try {
    for (const [name, screen] of Object.entries(screens)) {
      if (name === own) continue;
      await show(screen);
      await check(name);
    }
  } finally {
    await show(screens[own]!);
    await cdp.detach();
  }
}
