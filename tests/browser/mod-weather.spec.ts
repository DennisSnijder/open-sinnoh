/**
 * A mod's script brings its own weather, on the fixture (no ROM), desktop and phone: an original mod installed from its
 * .zip and turned on, its storm darkens the people through the weather's light, and the sky clears again.
 */
import { Buffer } from 'node:buffer';
import { expect, test } from '@playwright/test';
import type { Id } from '@opensinnoh/core';
import { modZip } from '../fixtures/mod.ts';
import { momentModFiles } from '../fixtures/moment-mod.ts';
import { fileChooser } from './engine.ts';
import { fastOpening } from './intro.ts';
import { openOptionsData, saveGame, sheetIn } from './save.ts';

const SHOTS = 'test-artifacts/mod-weather';
const M = 'sky-mod';

test("a mod's storm darkens who stands in it, and clears", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const data = page.locator('[data-screen="options"]');
  const idle = () => page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.sceneLoading());
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('z');
  await idle();
  await saveGame(page);
  await openOptionsData(page);
  const dim = [0.12, 0.12, 0.2];
  const files = momentModFiles({
    id: M,
    moments: [],
    lights: [{ id: `${M}:LIGHT_STORM`, lights: [{ color: dim, direction: [0, -1, 0] }, null, null, null], diffuse: [0.4, 0.4, 0.4], ambient: [0.2, 0.2, 0.2], specular: [0, 0, 0], emission: [0, 0, 0] }],
    weathers: [{ id: `${M}:STORM`, name: 'STORM', light: `${M}:LIGHT_STORM` }],
    ir: '~:Storm::\n  opensinnoh_set_weather weather(~:STORM)\n  end\n\n~:Clear::\n  opensinnoh_set_weather weather(fixture:OVERWORLD_WEATHER_CLEAR)\n  end\n',
  });
  const [chooser] = await Promise.all([fileChooser(page), data.locator('[data-setting="installMod"] .options-value').click()]);
  await chooser.setFiles({ name: `${M}.zip`, mimeType: 'application/zip', buffer: Buffer.from(modZip(files)) });
  await expect(data.locator('.options-desc.is-status')).toContainText('Installed sky mod 1.0.0.');
  await data.locator(`[data-setting="mod/${M}"] .options-value`).click();
  await sheetIn(page);
  await data.locator('.options-sheet [data-tap="settings:choose:0"]').click();
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await expect(page.locator('.ui-notice.is-info')).toContainText('Enabled sky mod.', { timeout: 60_000 });
  await idle();
  await expect(page.locator('.ui-notice.is-info')).toHaveCount(0, { timeout: 30_000 });

  /** How many pixels have the player's red shirt as it is by day (the fixture's ground is painted, not lit). */
  const red = async () => {
    const png = (await page.screenshot()).toString('base64');
    return page.evaluate(async (png) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, image.width, image.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i]! > 170 && data[i + 1]! < 80 && data[i + 2]! < 80) n++;
      return n;
    }, png);
  };
  const run = (label: string) => page.evaluate((label) => window.openSinnohApp!.game.scripts.start({ label: label as Id, zone: window.openSinnohApp!.game.state.player.zone, source: 'test' }), `${M}:${label}`);
  const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });
  const fair = await red();
  expect(fair).toBeGreaterThan(200);
  await shot('fair');
  await run('Storm');
  await expect.poll(red).toBe(0);
  await shot('storm');
  await run('Clear');
  await expect.poll(red).toBeGreaterThan(fair * 0.9);
  expect(errors).toEqual([]);
});
