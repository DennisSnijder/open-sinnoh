/**
 * The player's pictures outside the field in the app (both ROMs: OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM; desktop): in
 * the HeartGold look Ethan or Lyra throws the ball in battle and stands on the Trainer Card, in the Hall of Fame, in the
 * Pokédex's size and weight checks and on the Town Map; in Platinum's look it is Lucas or Dawn, on the Town Map in their
 * own colours. Fly's and the League's cut-ins show them too, in each game's own pictures. The menus' views come from the
 * menus themselves, shown in place of the game's.
 * Screenshots go to test-artifacts/heartgold-look (gitignored: ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_DEVICE_OPTIONS, HGSS_PLAYER_CLASSES, markCaught, setupPokemon, type AppHost, type AppRequest, type AppView, type GameState } from '@opensinnoh/contracts';
import { DEFAULT_CLOCK, type Button, type Id } from '@opensinnoh/core';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { createApp } from '../fixtures/settled.ts';
import { johtoSlice } from '../johto-rom.ts';
import { romSlice } from '../rom.ts';
import { seedHgssAddon, seedRomImport } from './seed.ts';
import { settle } from './settle.ts';

const SHOTS = 'test-artifacts/heartgold-look';
const GENDERS = ['male', 'female'] as const;
test.skip(!process.env.OPENSINNOH_NDS_ROM || !process.env.OPENSINNOH_HGSS_ROM, 'OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM are needed');
test.describe.configure({ mode: 'serial', timeout: 300_000 });

let page: Page;
const errors: string[] = [];
test.beforeAll(async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'desktop');
  test.setTimeout(300_000);
  const use = info.project.use;
  page = await (await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  await seedHgssAddon(page);
});
test.afterAll(async () => {
  await page?.context().close();
});

/** The views the menus make for a player of that gender: the card, the size and weight checks, the map, the Hall of Fame's group. */
function views(character: number, gender: 'male' | 'female'): { views: Record<'card' | 'size' | 'weight' | 'map' | 'fame', AppView>; party: GameState['party'] } {
  const { registries, loaded } = loadGamePacks([romSlice().pack, johtoSlice()]);
  const id = (s: string) => `platinum:${s}` as Id;
  const state: GameState = newGameState([...registries.newGame.values()][0]!, registries, loaded.order, 1);
  state.gender = gender;
  state.player = { ...state.player, zone: id('MAP_HEADER_JUBILIFE_CITY'), x: 170, z: 750 };
  state.party.push(setupPokemon(state, registries, 0, id('SPECIES_TURTWIG'), 12));
  // Turtwig, the Sinnoh Pokédex's first entry.
  state.pokedex.obtained = true;
  markCaught(state, registries, state.party[0]!);
  const options = { ...DEFAULT_DEVICE_OPTIONS, character };
  const host = { options: () => options, setOption: () => {}, save: () => {}, fieldMoveCheck: () => 'location', useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK } as unknown as AppHost;
  const open = (request: AppRequest) => {
    const app = createApp(request, { registries, state, log: { stub: () => {} }, host });
    const step = (pressed: Button[] = [], tap?: string) => void app.step({ held: pressed, pressed, touch: null, ...(tap ? { tap } : {}) });
    const until = (ok: (v: AppView) => boolean): AppView => {
      for (let i = 0; i < 5000; i++, step()) if (ok(app.view()!)) return structuredClone(app.view()!);
      throw new Error(`the ${request.app} never got there`);
    };
    return { step, until };
  };
  const menu = (entry: string) => {
    const m = open({ app: 'start-menu' });
    const v = m.until((v) => v.app === 'start-menu');
    m.step([], `entry:${v.app === 'start-menu' ? v.entries.findIndex((e) => e.id === entry) : -1}`);
    return m;
  };
  const dex = menu('pokedex');
  dex.until((v) => v.app === 'pokedex');
  for (let i = 0; i < 30; i++) dex.step();
  dex.step(['a']);
  for (let i = 0; i < 60; i++) dex.step();
  dex.step([], 'page:3');
  const size = dex.until((v) => 'size' in v && !!v.size);
  dex.step(['a']);
  const weight = dex.until((v) => 'size' in v && !!v.size && typeof v.size === 'object' && 'weigh' in v.size && !!v.size.weigh);
  const party = structuredClone(state.party);
  const all = {
    card: menu('trainer').until((v) => v.app === 'trainer-card'),
    size,
    weight,
    map: open({ app: 'town-map' }).until((v) => v.app === 'town-map' && !v.fade && !!v.player),
    fame: open({ app: 'hall-of-fame', mode: 'record' }).until((v) => v.app === 'hall-of-fame' && v.mode === 'record' && !!v.group && v.group.lines.length > 0),
  };
  return { views: all, party };
}

/** The Town Map's canvas, 24×24 DS px about the player. */
const head = (x: number, y: number) =>
  page.evaluate(([x, y]) => [...document.querySelector<HTMLCanvasElement>('.town-map-scene canvas')!.getContext('2d')!.getImageData(x! - 12, y! - 12, 24, 24).data], [x, y] as const);

/** What the two cut-ins drew in the HeartGold look, by gender and name: Platinum's look must draw something else. */
const cutIns = new Map<string, string>();
/** The picture on a canvas that fills the view, about `x` at its middle height, as one number. */
const drawn = (canvas: string, x: number) =>
  page.evaluate(([canvas, x]) => {
    const c = document.querySelector<HTMLCanvasElement>(canvas)!;
    const k = c.width / innerWidth;
    const [w, h] = [Math.round(200 * k), Math.round(160 * k)];
    return [...c.getContext('2d')!.getImageData(Math.round(x * k - w / 2), Math.round((c.height - h) / 2), w, h).data].reduce((n, v) => (Math.imul(n, 31) + v) | 0, 7).toString();
  }, [canvas, x] as const);

for (const [look, character] of [['heartgold', 1], ['platinum', 0]] as const) {
  test(`the ${look} look: the battle and the menus`, async () => {
    await page.goto('/?replay');
    await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
    const shot = async (name: string) => {
      await settle(page);
      await page.screenshot({ path: `${SHOTS}/${look}-${name}.png` });
    };
    for (const gender of GENDERS) {
      const shown = views(character, gender);
      const heads: number[][] = [];
      for (const [name, view] of Object.entries(shown.views)) {
        await page.evaluate((v) => {
          const { game } = window.openSinnohApp!;
          (window as unknown as { ownApp?: typeof game.app }).ownApp ??= game.app;
          game.app = () => v;
        }, view);
        await page.evaluate(() => window.openSinnohGame!.advance(1));
        await expect(page.locator(`[data-screen="${view.app}"]`).first()).toBeVisible();
        await page.waitForTimeout(1500);
        await shot(`${gender}-${name}`);
        if (view.app === 'town-map') heads.push(await head(view.player!.x, view.player!.y));
      }
      // The beret's red; dark hair and a yellow band on the cap; white hats.
      const px = heads[0]!;
      const count = (is: (r: number, g: number, b: number) => boolean) => Array.from({ length: px.length / 4 }, (_, i) => is(px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!)).filter(Boolean).length;
      const red = count((r, g, b) => r > 150 && g < 120 && b < 130);
      const yellow = count((r, g, b) => r > 230 && g > 150 && g < 200 && b < 90);
      const white = count((r, g, b) => r > 215 && g > 210 && b > 225);
      if (gender === 'female') expect(white, 'a white hat').toBeGreaterThan(20);
      else if (look === 'platinum') expect(red, "Lucas's red beret").toBeGreaterThan(30);
      else expect(yellow, "Ethan's yellow band").toBeGreaterThan(15);

      await page.evaluate(async ({ gender, character, party }) => {
        const { game } = window.openSinnohApp!;
        game.app = (window as unknown as { ownApp: typeof game.app }).ownApp;
        await window.openSinnohGame!.reset(1);
        window.openSinnohGame!.setOption('character', character);
        Object.assign(game.state, { gender, party });
        // The fade that the reset begins with lies over Fly's picture too.
        for (let i = 0; i < 300 && window.openSinnohGame!.snapshot().fade; i++) window.openSinnohGame!.advance(1);
      }, { gender, character, party: shown.party });
      const differs = async (name: string, canvas: string, x: number) => {
        // Its pictures load as it is first drawn.
        await page.waitForTimeout(1500);
        await shot(`${gender}-${name}`);
        const now = await drawn(canvas, x);
        if (look === 'heartgold') cutIns.set(`${gender}-${name}`, now);
        else expect(now, `${gender} ${name}`).not.toBe(cutIns.get(`${gender}-${name}`));
      };
      await page.evaluate(({ gender, hgss }) => {
        const { world } = window.openSinnohApp!.game;
        world.flyScene = () => ({ gender, ...(hgss ? { hgssLook: true as const } : {}), band: { x1: 0, y1: 56, x2: 256, y2: 136, pattern: true }, wind: [], mon: null, player: { x: 128, y: 96, scale: 1, rotation: 0, anim: 0, tick: 0 }, bird: null });
      }, { gender, hgss: look === 'heartgold' });
      await differs('fly', '#overlay-canvas', 520); // the cut-in is about the player, who stands left of the middle
      await page.evaluate(() => delete (window.openSinnohApp!.game.world as { flyScene?: unknown }).flyScene);
      await page.evaluate(() => window.openSinnohApp!.game.loadBattleEngine());
      const cls = await page.evaluate(() => {
        const g = window.openSinnohGame!;
        window.openSinnohApp!.game.world.startBattle({ kind: 'wild', trainers: [], wild: [{ species: 'platinum:SPECIES_BIDOOF' as never, level: 4 }] });
        for (let i = 0; i < 5000; i++) {
          const t = g.battleView()?.trainer;
          if (t && t.throwTick !== null && t.throwTick > 14) return t.class;
          g.advance(1);
        }
        return null;
      });
      expect(cls).toBe(look === 'heartgold' ? HGSS_PLAYER_CLASSES[gender] : `platinum:TRAINER_CLASS_PLAYER_${gender.toUpperCase()}`);
      await page.waitForTimeout(1500);
      await shot(`${gender}-battle`);
      await page.evaluate(() => {
        const battle = window.openSinnohApp!.game.battle as unknown as { view(): object };
        const view = battle.view.bind(battle);
        battle.view = () => ({ ...view(), transition: { cutIn: 'league-aaron', tick: 90, foe: 'Foe' } });
      });
      await differs('league', '#battle-canvas', 180);
      await page.evaluate(() => delete (window.openSinnohApp!.game.battle as unknown as { view?: unknown }).view);
    }
    expect(errors).toEqual([]);
  });
}

/** The pixels of a beret's red, a cap's band's yellow and a hat's white about the player's card at Spear Pillar. */
const cardColours = () =>
  page.evaluate(() => new Promise<{ red: number; yellow: number; white: number }>((resolve) => requestAnimationFrame(() => {
    const src = document.getElementById('main-canvas') as HTMLCanvasElement;
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = [src.width, src.height];
    const c = copy.getContext('2d')!;
    c.drawImage(src, 0, 0);
    const { data } = c.getImageData(Math.round(src.width * 0.46), Math.round(src.height * 0.64), Math.round(src.width * 0.08), Math.round(src.height * 0.16));
    const n = { red: 0, yellow: 0, white: 0 };
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      if (r > 150 && g < 120 && b < 130) n.red++;
      if (r > 230 && g > 150 && g < 200 && b < 90) n.yellow++;
      if (r > 215 && g > 210 && b > 225) n.white++;
    }
    resolve(n);
  })));

test('the summoning at Spear Pillar: the player in their look with their back to us, as Cyrus turns to them', async () => {
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  for (const [look, character] of [['heartgold', 1], ['platinum', 0]] as const) {
    for (const gender of GENDERS) {
      await page.evaluate(async ({ gender, character }) => {
        await window.openSinnohGame!.reset(1);
        window.openSinnohGame!.setOption('character', character);
        const { game } = window.openSinnohApp!;
        game.state.gender = gender;
        game.state.vars['platinum:VAR_SPEAR_PILLAR_STATE'] = 2;
        game.world.warp('platinum:MAP_HEADER_SPEAR_PILLAR' as never, 31, 35, 'up');
        window.openSinnohGame!.advance(200);
        game.scripts.start({ label: 'platinum:SpearPillar_Cyrus' as never, zone: game.state.player.zone, source: 'test' });
        for (let i = 0; i < 20000; i++) {
          const scene = game.world.view().storyScene;
          if (scene?.phase === 'giratina' && scene.actors.some((a) => a.key === 'cyrus' && a.tick === 16)) return;
          if (game.scripts.view().message?.waitingForInput) game.press('a');
          game.tick();
          game.release('a');
        }
        throw new Error('Cyrus never turned round');
      }, { gender, character });
      // The scene asks for the player's card when it first draws it, and keeps the picture before it until the card is there.
      await settle(page);
      await page.waitForFunction(() => !window.openSinnohApp!.sceneLoading());
      await settle(page);
      await page.screenshot({ path: `${SHOTS}/${look}-${gender}-pillar.png` });
      const { red, yellow, white } = await cardColours();
      if (gender === 'female') expect(white, `${look}: a white hat`).toBeGreaterThan(500);
      else if (look === 'platinum') expect(red, "Lucas's red beret").toBeGreaterThan(1000);
      else expect(yellow, "Ethan's yellow band").toBeGreaterThan(200);
      if (look === 'heartgold') cutIns.set(`${gender}-pillar`, JSON.stringify([red, yellow, white]));
      else expect(JSON.stringify([red, yellow, white]), `${gender}: another character`).not.toBe(cutIns.get(`${gender}-pillar`));
    }
  }
  expect(errors).toEqual([]);
});
