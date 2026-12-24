/**
 * Mail in the app on the real ROM (OPENSINNOH_NDS_ROM; desktop and phone), through tests/rom-replays sys-mail: the letter
 * being written, its sentence and words, the letter being read, and the PC's MAILBOX. At each screenshot line the screen
 * passes the shared fit checks (fit.ts); the sentence's arrows and the letter's lines are also tapped for real.
 * Screenshots go to test-artifacts (ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import type { EasyChatView, MailView } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';
import { screenProblems } from './fit.ts';
import { runReplay } from './replay.ts';
import { seedRomImport } from './seed.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const app = <V>(page: Page) => page.evaluate(() => window.openSinnohGame!.snapshot().app) as Promise<V>;
const ticks = (page: Page, n: number) => page.evaluate((t) => window.openSinnohGame!.advance(t), n);
/** A click on desktop, a finger's tap on the phone. */
async function touch(page: Page, selector: string, mobile: boolean) {
  const target = page.locator(selector);
  await (mobile ? target.tap() : target.click());
  await ticks(page, 3);
}

test('sys-mail in the app', async ({ page }, info) => {
  test.setTimeout(600_000);
  const mobile = !!info.project.use.isMobile;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  const { registries } = loadGamePacks([romSlice().pack]);
  const checks: Record<string, () => Promise<void>> = {
    async 'mail-write'() {
      // The second line, then back.
      await touch(page, '.mail-screen [data-tap="field:1"]', mobile);
      expect((await app<EasyChatView>(page)).sentence).toBeDefined();
      await page.evaluate(() => window.openSinnohGame!.press('b'));
      await ticks(page, 3);
      await page.evaluate(() => window.openSinnohGame!.release('b'));
      await ticks(page, 3);
      await touch(page, '.easy-chat-screen [data-tap="yes"]', mobile);
      expect(await app<MailView>(page)).toMatchObject({ app: 'mail', cursor: 1, sentences: ['', '', ''] });
    },
    async 'mail-sentence'() {
      const first = (await app<EasyChatView>(page)).sentence;
      await touch(page, '.easy-chat-screen [data-tap="sentence:next"]', mobile);
      expect((await app<EasyChatView>(page)).sentence).not.toEqual(first);
      await touch(page, '.easy-chat-screen [data-tap="sentence:prev"]', mobile);
      expect((await app<EasyChatView>(page)).sentence).toEqual(first);
      // The touch screen's buttons: ABC MODE and back.
      await expect(page.locator('.easy-chat-screen')).not.toHaveClass(/plain/);
      await touch(page, '.easy-chat-screen [data-tap="by:letter"]', mobile);
      expect(await app<EasyChatView>(page)).toMatchObject({ by: 'letter', mode: 'slots' });
      await touch(page, '.easy-chat-screen [data-tap="by:group"]', mobile);
      expect(await app<EasyChatView>(page)).toMatchObject({ by: 'group', mode: 'slots' });
      // The lists slide sideways, the old ones a picture that goes; with reduced motion they change at once.
      const slides = (...taps: string[]) =>
        page.evaluate(async (ids) => {
          for (const id of ids) {
            window.openSinnohGame!.tap(id);
            window.openSinnohGame!.advance(1);
          }
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return document.querySelectorAll('.easy-chat-screen .ec-lists').length;
        }, taps);
      expect(await slides('by:letter')).toBe(2);
      await expect(page.locator('.easy-chat-screen .ec-lists')).toHaveCount(1);
      // Two steps within one drawn frame: the blanks to the words, and back.
      await slides('slot:0', 'group:0');
      await expect(page.locator('.easy-chat-screen .ec-words')).toHaveCount(1);
      await slides('by:group', 'group:12');
      await expect(page.locator('.easy-chat-screen .ec-lists.waiting')).toHaveCount(1);
      await slides('by:letter');
      await expect(page.locator('.easy-chat-screen .ec-lists')).toHaveCount(1);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await slides('by:group')).toBe(1);
      await page.emulateMedia({ reducedMotion: null });
    },
    async 'mail-words'() {},
    async 'mail-written'() {},
    async 'mail-read'() {
      expect(await page.locator('.mail-screen .mail-icon > *').count()).toBe(2);
    },
    async mailbox() {},
    async 'mailbox-menu'() {},
  };
  const base = pageDriver(page, 'test-artifacts/mail', `${info.project.name}-sys-mail`);
  const seen: string[] = [];
  const result = await runReplay(
    {
      ...base,
      async screenshot(name: string) {
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        await checks[name]!();
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        // The screen's slide in.
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => (a as CSSAnimation).animationName?.startsWith('ui-in')).map((a) => a.finished)));
        expect(await screenProblems(page), name).toEqual([]);
        seen.push(name);
        return base.screenshot!(name);
      },
    },
    readReplay('sys-mail.replay'),
    { registries, seed: 1, name: 'sys-mail.replay', resolve: resolveReplay, repeat: false },
  );
  expect(result.error).toBeUndefined();
  expect(seen).toEqual(Object.keys(checks));
  expect(errors).toEqual([]);
});
