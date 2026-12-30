/**
 * Anonymous analytics in the game (telemetry/analytics.ts): requests to our own `/counts` are intercepted (nothing leaves
 * the machine), and none goes to PostHog itself. The test build opts in with `window.openSinnohTestAnalytics`; without it, and
 * under Do Not Track or Global Privacy Control, nothing is sent. Events carry only their allowed properties, and analytics
 * writes no cookie and no storage but the number of a player who allowed linked visits. Fixture pack and the ROM page; no ROM needed.
 */
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { fakeImports, fakeImportWorker, fakeRom, importDone } from './fake-import.ts';
import { skipSetup } from './intro.ts';
import { saveSlot } from './save.ts';

interface Sent {
  api_key: string;
  event: string;
  distinct_id: string;
  properties: Record<string, unknown>;
}

const SHARED = ['site', 'version', 'device', 'installed', 'viewport', 'language', 'linked', '$browser', '$browser_version', '$os', '$process_person_profile', '$host', '$timezone'];
const COMMON = [...SHARED, '$cookieless_mode', '$raw_user_agent'];
const LINKED = [...SHARED, '$session_id', '$ip', '$geoip_disable'];
const LINK_KEY = 'lantern-nds:linked-visits';
const OPENED = ['$pageview', 'app_open', 'rom_page_view'];

/** Records every count of the context, answered as PostHog would; a request to PostHog itself fails the test. */
async function intercept(context: BrowserContext): Promise<Sent[]> {
  const sent: Sent[] = [];
  await context.route('**/counts', async (route) => {
    expect(route.request().method()).toBe('POST');
    sent.push(JSON.parse(route.request().postData()!) as Sent);
    await route.fulfill({ status: 200, body: '{"status":"Ok"}' });
  });
  await context.route(/posthog\.com/, (route) => {
    throw new Error(`a request went to ${route.request().url()}`);
  });
  return sent;
}

const optIn = (page: Page) => page.addInitScript(() => ((window as { openSinnohTestAnalytics?: boolean }).openSinnohTestAnalytics = true));

/** Analytics' own traces in the browser: none allowed (the app's own settings keys are not analytics). */
const traces = (page: Page) =>
  page.evaluate(async () => ({
    cookie: document.cookie,
    local: Object.keys(localStorage).filter((k) => /posthog|^ph_|analytic|distinct/i.test(k)),
    session: Object.keys(sessionStorage).filter((k) => /posthog|^ph_|analytic|distinct/i.test(k)),
    dbs: (await indexedDB.databases()).map((d) => d.name).filter((n) => /posthog|analytic/i.test(n ?? '')),
  }));

const names = (sent: Sent[]) => sent.map((e) => e.event);

test('the way in: the page, a refused file and an import, cookieless, with the allowed properties', async ({ page, context }) => {
  const sent = await intercept(context);
  await optIn(page);
  await page.goto('/?utm_source=youtube&utm_campaign=trailer');
  await expect(page.locator('#picker')).toBeVisible();
  await expect.poll(() => names(sent)).toEqual(OPENED);
  // A file that is not a ROM is refused before an import starts; one with a ROM's code starts one (the worker refuses it).
  await page.locator('#rom-input').setInputFiles(fakeRom(''));
  await expect(page.getByRole('alert')).toBeVisible();
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect.poll(() => names(sent)).toEqual([...OPENED, 'rom_refused', 'rom_import_start', 'rom_import_failed']);
  for (const e of sent) {
    expect(e).toMatchObject({ api_key: 'phc_nt86bScPDMTWrGxzRg6TirzTKa6CHprPKNnU2sCo4Yqt', distinct_id: '$posthog_cookieless' });
    expect(e.properties).toMatchObject({ site: 'game', $cookieless_mode: true, $process_person_profile: false, installed: false, language: 'en', linked: false });
    expect(['desktop', 'phone', 'tablet']).toContain(e.properties.device);
    expect(['small', 'medium', 'large']).toContain(e.properties.viewport);
  }
  const [view, open, romPage, refused, start, failed] = sent;
  expect(Object.keys(view!.properties).sort()).toEqual([...COMMON, '$current_url', '$pathname', '$referring_domain', 'utm_source', 'utm_campaign'].sort());
  expect(view!.properties).toMatchObject({ $current_url: new URL('/', page.url()).href, $referring_domain: '$direct', utm_source: 'youtube', utm_campaign: 'trailer' });
  expect(Object.keys(open!.properties).sort()).toEqual([...COMMON, '$referring_domain', 'utm_source', 'utm_campaign'].sort());
  expect(Object.keys(romPage!.properties).sort()).toEqual([...COMMON, 'returning'].sort());
  expect(romPage!.properties.returning).toBe(false);
  expect(Object.keys(refused!.properties).sort()).toEqual([...COMMON, 'reason', 'addon', 'returning'].sort());
  expect(Object.keys(start!.properties).sort()).toEqual([...COMMON, 'addon', 'returning'].sort());
  expect(start!.properties.addon).toBe(false);
  expect(Object.keys(failed!.properties).sort()).toEqual([...COMMON, 'reason', 'addon', 'returning'].sort());
  expect(await context.cookies()).toEqual([]);
  expect(await traces(page)).toEqual({ cookie: '', local: [], session: [], dbs: [] });
});

test('the first run: rom_import_start and _done for Platinum, then for HeartGold added beside it, and hgss_addon_enabled', async ({ page, context }) => {
  const sent = await intercept(context);
  await optIn(page);
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await page.locator('#addon-input').setInputFiles(fakeRom('IPKE'));
  await importDone(page, 0);
  await expect.poll(() => fakeImports(page)).toHaveLength(2);
  await importDone(page, 1, true);
  await expect(page.locator('#start-playing')).not.toHaveAttribute('aria-disabled');
  await expect.poll(() => names(sent)).toEqual([...OPENED, 'rom_import_start', 'rom_import_done', 'rom_import_start', 'rom_import_done', 'hgss_addon_enabled']);
  const [start, done, , , addon] = sent.slice(OPENED.length);
  expect(sent.map((e) => e.properties.addon)).toEqual([undefined, undefined, undefined, false, false, true, true, undefined]);
  expect(start!.properties.returning).toBe(false);
  expect(done!.properties.duration).toBeDefined();
  expect(Object.keys(done!.properties).sort()).toEqual([...COMMON, 'addon', 'duration', 'returning'].sort());
  expect(Object.keys(addon!.properties).sort()).toEqual([...COMMON].sort());
});

const link = (page: Page) => page.evaluate((k) => localStorage.getItem(k), LINK_KEY);
/** Options › Privacy of the title. */
async function openPrivacy(page: Page): Promise<Locator> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await page.locator('.tm-options').click();
  const board = page.locator('[data-screen="options"]');
  await board.locator('[role="tab"][data-section="privacy"]').click();
  return board;
}
const toggle = (board: Locator, id: string) => board.locator(`[data-setting="${id}"]`).getByRole('switch');

for (const answer of ['Allow', "Don't allow"] as const) {
  test(`linked visits: "${answer}" on the ROM page's question`, async ({ page, context }) => {
    const sent = await intercept(context);
    await optIn(page);
    await fakeImportWorker(page);
    await page.goto('/');
    await page.locator('#rom-input').setInputFiles(fakeRom());
    const wizard = page.locator('#wizard');
    await expect(wizard.locator('.fr-choices')).toHaveAttribute('data-question', 'reports');
    expect(await link(page)).toBeNull();
    await wizard.getByRole('button', { name: answer }).or(wizard.locator('.os-choice', { hasText: answer })).first().click();
    await expect(wizard.getByRole('heading', { name: 'That is all for now' })).toBeVisible();
    const id = await link(page);
    await page.reload();
    await expect(page.locator('#picker')).toBeVisible();
    if (answer === 'Allow') {
      expect(id).toMatch(/^[\da-f-]{36}$/);
      await expect.poll(() => names(sent)).toEqual([...OPENED, 'rom_import_start', 'visits_linked', ...OPENED]);
      // The visit of the yes goes on as it began; the next one is linked.
      expect(sent.map((e) => e.distinct_id === id)).toEqual([false, false, false, false, true, true, true, true]);
      expect(Object.keys(sent[4]!.properties).sort()).toEqual([...LINKED].sort());
      expect(sent[6]!.properties).toMatchObject({ linked: true, $ip: '0.0.0.0', $geoip_disable: true, $process_person_profile: false });
    } else {
      expect(id).toBeNull();
      await expect.poll(() => names(sent)).toEqual([...OPENED, 'rom_import_start', ...OPENED]);
      expect(sent.every((e) => e.distinct_id === '$posthog_cookieless')).toBe(true);
    }
    expect(await context.cookies()).toEqual([]);
  });
}

test('linked visits: a yes to error reports from before is no yes to this; the switch in Options is off, and one of its own', async ({ page, context }) => {
  const sent = await intercept(context);
  await optIn(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('lantern-nds:setup', '["reports","addon","textSpeed","visualStyle","menuStyle"]');
    localStorage.setItem('lantern-nds:error-reports', 'true');
  });
  await page.goto('/?packs=fixture&title');
  // No new question on the way to the menu.
  let board = await openPrivacy(page);
  await expect(toggle(board, 'reports')).toHaveAttribute('aria-checked', 'true');
  await expect(toggle(board, 'links')).toHaveAttribute('aria-checked', 'false');
  expect(await link(page)).toBeNull();
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.every((e) => e.distinct_id === '$posthog_cookieless' && e.properties.linked === false)).toBe(true);

  await toggle(board, 'links').click();
  await expect(toggle(board, 'links')).toHaveAttribute('aria-checked', 'true');
  const id = await link(page);
  await expect.poll(() => sent.at(-1)).toMatchObject({ event: 'visits_linked', distinct_id: id });
  await page.reload();
  await expect.poll(() => sent.at(-1)!.distinct_id).toBe(id);
  board = await openPrivacy(page);
  await toggle(board, 'links').click();
  await expect(toggle(board, 'links')).toHaveAttribute('aria-checked', 'false');
  expect(await link(page)).toBeNull();
  // The reports are as they were.
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:error-reports'))).toBe('true');
  await toggle(board, 'links').click();
  await expect.poll(() => link(page)).not.toBeNull();
  expect(await link(page)).not.toBe(id);
});

test('CONTINUE sends game_continue; replays send nothing', async ({ page, context }) => {
  test.setTimeout(120_000);
  const sent = await intercept(context);
  await optIn(page);
  await skipSetup(page);
  // A save made on the replay bridge (its ticks are the test's, not the wall clock's), which sends nothing.
  await page.goto('/?packs=fixture&replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true);
  expect(await page.evaluate(() => window.openSinnohGame!.advanceText(3000))).not.toBeNull();
  expect(await page.evaluate(() => window.openSinnohGame!.until({ kind: 'idle' }, 600))).not.toBeNull();
  await saveSlot(page);
  // The installed app's Continue shortcut: the title loads the save at once. Wait on the event itself: `#title`
  // is not there yet while the app still loads, so its absence says nothing.
  await page.goto('/?packs=fixture&title&continue');
  await expect.poll(() => sent.map((e) => e.event), { timeout: 60_000 }).toEqual(['$pageview', 'app_open', 'game_continue']);
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 30_000 });
  expect(Object.keys(sent[2]!.properties).filter((k) => !COMMON.includes(k)).sort()).toEqual(['badges', 'hall_of_fame', 'last_saved', 'play_time', 'step', 'step_number']);
  expect(await context.cookies()).toEqual([]);
  expect(await traces(page)).toEqual({ cookie: '', local: [], session: [], dbs: [] });
});

for (const signal of ['Do Not Track', 'Global Privacy Control', 'no opt-in'] as const) {
  test(`nothing is sent with ${signal}`, async ({ page, context }) => {
    const sent = await intercept(context);
    if (signal !== 'no opt-in') await optIn(page);
    if (signal === 'Do Not Track') await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'doNotTrack', { get: () => '1' }));
    if (signal === 'Global Privacy Control') await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
    // Whatever the player had answered.
    await page.addInitScript((k) => localStorage.setItem(k, '0b4d2f0e-6c1d-4a53-9a3e-5f1c2b7d8e90'), LINK_KEY);
    await page.goto('/');
    await expect(page.locator('#picker')).toBeVisible();
    await page.locator('#rom-input').setInputFiles({ name: 'rom.nds', mimeType: 'application/octet-stream', buffer: Buffer.alloc(4096) });
    await expect(page.locator('#picker-error')).toBeVisible({ timeout: 30_000 });
    expect(sent).toEqual([]);
  });
}
