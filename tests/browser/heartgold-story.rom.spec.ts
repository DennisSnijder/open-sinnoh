/**
 * HeartGold's new game to Route 29 in the app (OPENSINNOH_HGSS_ROM; skipped without it; docs/research/heartgold-1.md
 * H2), desktop and phone, with the HeartGold preview on: hg-cp1.replay through the bridge, with shots of Mom's scene,
 * Elm's call, the starter choice (a choice window over the lab, not Platinum's briefcase), Lyra outside the lab, Elm
 * at the west exit and Route 29. Screenshots go to test-artifacts/heartgold-story (gitignored: ROM content).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { loadGamePacks } from '@opensinnoh/game';
import { HEARTGOLD_ROM, hgssSlice } from '../hgss-rom.ts';
import { runReplay } from './replay.ts';
import { seedHgssImport } from './seed.ts';
import { pageDriver } from '../../packages/cli/src/browser.ts';

const ROM = HEARTGOLD_ROM;
const SHOTS = 'test-artifacts/heartgold-story';

test.skip(!ROM, 'OPENSINNOH_HGSS_ROM is not set, or not the US HeartGold');

/** hg-cp1 with a screenshot after the line that starts each `shots` key (the first line containing it). */
function withShots(text: string, shots: Record<string, string>): string {
  const lines = text.split('\n');
  for (const [after, name] of Object.entries(shots)) {
    const i = lines.findIndex((l) => l.trim() === after);
    if (i < 0) throw new Error(`hg-cp1.replay: no line "${after}"`);
    lines.splice(i + 1, 0, `+0 screenshot ${name}`);
  }
  return lines.join('\n');
}

test("HeartGold: hg-cp1 in the app, from the bedroom past Mom, the starter choice in Elm's lab, to Route 29", async ({ page }, info) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedHgssImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  const { registries } = loadGamePacks([hgssSlice().pack]);
  const text = withShots(readFileSync(join(import.meta.dirname, '../hgss-replays/hg-cp1.replay'), 'utf8'), {
    'until message 300': 'mom',
    'until message 200': 'elm',
    'until choice 300': 'starter-choice',
    'until yesno 300': 'nickname',
    'until message 600': 'west-exit',
    'until state player.zone "heartgold:MAP_ROUTE_29" 600': 'route-29',
  });
  let choiceChecked = false;
  const result = await runReplay(pageDriver(page, SHOTS, info.project.name), text, {
    registries,
    seed: 1,
    name: 'hg-cp1.replay',
    // At the starter choice: the choice window is drawn over the field, and Platinum's briefcase scene is not.
    beforeLineAt: ['screenshot'],
    async beforeLine(line) {
      if (choiceChecked || line.action.type !== 'screenshot' || line.action.name !== 'starter-choice') return;
      choiceChecked = true;
      await expect(page.locator('#panel-canvas')).toBeVisible();
      await expect(page.locator('.starter')).toHaveCount(0);
    },
  });
  expect(result.error).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(choiceChecked).toBe(true);
  expect(errors).toEqual([]);
});
