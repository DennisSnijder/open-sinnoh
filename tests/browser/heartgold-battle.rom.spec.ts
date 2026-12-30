/**
 * HeartGold's battle scene (OPENSINNOH_HGSS_ROM; skipped without it; docs/research/heartgold-1.md H3), on desktop and
 * phone with the HeartGold preview on (seedHgssImport): with a Cyndaquil in the party the player walks Route 29's tall
 * grass until a wild Pokémon appears; the battle shows HeartGold's backdrop, grass platforms, healthboxes and pictures
 * (no placeholder is drawn) and plays HeartGold's wild battle music through the worklet. Screenshots go to
 * test-artifacts/heartgold-battle.
 */
import { expect, test } from '@playwright/test';
import { createPokemon, type Id } from '@opensinnoh/core';
import { dexOf, pokeBallOf } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { HEARTGOLD_ROM, hgssSlice } from '../hgss-rom.ts';
import { battleSceneStats } from './canvas.ts';
import { seedHgssImport } from './seed.ts';

const ROM = HEARTGOLD_ROM;
const SHOTS = 'test-artifacts/heartgold-battle';

test.skip(!ROM, 'OPENSINNOH_HGSS_ROM is not set, or not the US HeartGold');

/** The loudest RMS the analyser sees over about a second of output. */
function loudness(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(async () => {
    const analyser = window.openSinnohApp!.audio.analyser;
    const buf = new Float32Array(analyser.fftSize);
    let best = 0;
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 40));
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      best = Math.max(best, Math.sqrt(sum / buf.length));
    }
    return best;
  });
}

test("HeartGold: a wild battle in Route 29's grass on HeartGold's backdrop, pictures and music", async ({ page }, info) => {
  test.setTimeout(400_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const reg = loadGamePacks([hgssSlice().pack]).registries;
  const cyndaquil = createPokemon(dexOf(reg), { species: 'heartgold:SPECIES_CYNDAQUIL' as Id, level: 12, pid: 0x1234_5679, ivs: 20, otId: 0x0001_0002, otName: 'Ethan', otGender: 'male', ball: pokeBallOf(reg) });

  await seedHgssImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  // A key press is the user gesture that resumes the audio context.
  await page.keyboard.press('Shift');
  await page.waitForFunction(() => window.openSinnohApp!.audio.context.state === 'running', undefined, { timeout: 10_000 });

  // A new game with a Cyndaquil, moved onto the first tall grass of Route 29 west of New Bark.
  const spot = await page.evaluate(async (mon) => {
    const g = window.openSinnohGame!;
    const game = window.openSinnohApp!.game;
    for (let i = 0; i < 600 && !game.canSave(); i++) g.advance(1);
    const env = JSON.parse(g.save()) as { state: { player: { zone: string; x: number; z: number }; party: unknown[]; objects: unknown[]; follower: unknown } };
    // Outdoors in New Bark (the new game starts in the bedroom since Oak's intro), where Route 29's grass is loaded.
    const [x0, z0] = [695, 397];
    env.state.player = { ...env.state.player, zone: 'heartgold:MAP_NEW_BARK', x: x0, z: z0 };
    env.state.party = [mon];
    env.state.objects = [];
    env.state.follower = null;
    g.load(JSON.stringify(env), 'arrival');
    // The map loads its chunks before the field is idle again.
    for (let i = 0; i < 600 && !game.canSave(); i++) {
      g.advance(1);
      await new Promise((r) => setTimeout(r, 5));
    }
    const grid = (game.world as unknown as { grid: { behaviour(x: number, z: number): string } }).grid;
    // Grass two tiles wide (a step back and forth stays in it), west of the start.
    for (let x = x0 - 1; x > x0 - 120; x--)
      for (let z = z0 - 20; z < z0 + 20; z++) {
        if (grid.behaviour(x, z) !== 'TALL_GRASS' || grid.behaviour(x - 1, z) !== 'TALL_GRASS') continue;
        env.state.player = { ...env.state.player, x, z, zone: 'heartgold:MAP_ROUTE_29', facing: 'left' } as typeof env.state.player;
        g.load(JSON.stringify(env), 'arrival');
        g.advance(2);
        return { x, z, zone: game.state.player.zone };
      }
    return null;
  }, cyndaquil);
  expect(spot?.zone).toBe('heartgold:MAP_ROUTE_29');

  // Step left and right in the grass until the encounter.
  const steps = await page.evaluate(() => {
    const g = window.openSinnohGame!;
    const game = window.openSinnohApp!.game;
    for (let step = 0; step < 400; step++) {
      const dir = step % 2 ? 'right' : 'left';
      g.press(dir);
      for (let i = 0; i < 16 && !game.inBattle(); i++) g.advance(1);
      g.release(dir);
      for (let i = 0; i < 8 && !game.inBattle(); i++) g.advance(1);
      if (game.inBattle()) return step;
    }
    return null;
  });
  expect(steps).not.toBeNull();
  expect(await page.evaluate(() => window.openSinnohApp!.game.sound.currentBgm())).toBe('heartgold:SEQ_GS_VS_NORAPOKE');

  // The battle on HeartGold's scene: up to the command prompt, the art in, nothing drawn as a placeholder.
  const view = await page.evaluate(() => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 3000 && g.battleView()?.prompt?.kind !== 'command'; i++) g.advance(1);
    return g.battleView();
  });
  expect(view?.prompt?.kind).toBe('command');
  expect([view?.background, view?.terrain]).toEqual(['heartgold:BACKGROUND_PLAIN', 'heartgold:TERRAIN_GRASS']);
  const enemy = view!.battlers.find((b) => b.side === 'enemy')!;
  const r29 = await page.evaluate(() => {
    const reg = window.openSinnohApp!.game.registries;
    const table = reg.encounters.get(reg.zones.get('heartgold:MAP_ROUTE_29' as never)!.encounters!)!;
    return [...table.land, ...Object.values(table.variants).flat()].map((s) => s.species as string);
  });
  expect(r29).toContain(enemy.species);
  await page.waitForFunction(() => window.openSinnohApp?.sceneLoading() === false, undefined, { timeout: 120_000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await page.evaluate(() => window.openSinnohApp!.battleScene().placeholders)).toBe(0);
  const pixels = await battleSceneStats(page);
  expect(pixels.colours).toBeGreaterThan(32);
  expect(pixels.lit).toBeGreaterThan(0.1);
  // Both healthboxes drawn.
  expect(await page.evaluate(() => window.openSinnohApp!.battleScene().healthboxes.length)).toBe(2);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-route-29.png` });

  // The music is heard: the battle's sequence through the worklet.
  expect(await page.evaluate(() => window.openSinnohApp!.game.sound.currentBgm())).toBe('heartgold:SEQ_GS_VS_NORAPOKE');
  await expect.poll(() => loudness(page), { timeout: 20_000 }).toBeGreaterThan(0.01);
  expect(await page.evaluate(() => window.openSinnohApp!.audio.errors)).toEqual([]);
  expect(errors).toEqual([]);
});
