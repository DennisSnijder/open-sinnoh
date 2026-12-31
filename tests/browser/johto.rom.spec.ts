/**
 * Johto J1 to J11 in the app (both ROMs: OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM; docs/research/johto-expansion.md), on
 * desktop and phone: with the `hgss` add-on imported, Options › Data lists Johto; turned on over a post-game save, the
 * Canalave sailor sails to New Bark (Platinum's boat scene), the town is drawn from the player's HeartGold ROM, and a
 * wild battle on Route 29 plays in Platinum's scene with Johto's music, at the band. The police ask the thief's name on
 * the naming screen, and the walk goes on through Violet City to Sprout Tower and into Dark Cave's dark, up Violet Gym's
 * elevator, to Route 32 and the Ruins of Alph; Union Cave, the Slowpoke Well, Azalea's Apricorn tree, Kurt's list, a ride
 * in Azalea's Gym and Ilex Forest's tree; Route 34 with the Day Care's yard, Goldenrod with its lift and Gym, and Route 35;
 * the strange tree on Route 36, Ecruteak City, its theater, the Burned Tower with the beasts, and Morty's Gym in the dark;
 * Moomoo Farm, Olivine City with its Lighthouse, the sea routes, Cianwood City, and both Gyms, Chuck's waterfall before and
 * after the winch; Mahogany Town with the Lake of Rage and Team Rocket's hideout; Goldenrod and its Radio Tower held by
 * Team Rocket, the player in their uniform, the underground, Route 44 and the Ice Path; Blackthorn City, a gondola of its
 * Gym, the Dragon's Den and its shrine, Routes 45 and 46, Bell Tower, the dance on its roof with Ho-Oh's flight and
 * landing, and Lugia in its cave; Routes 27 and 26, Tohjo Falls, Victory Road, the Indigo Plateau with the League's hall
 * and rooms, the Hall of Fame, HeartGold's credits and Elm's lab after them; the trainer card's Johto page, in both menu styles. Without the add-on, Options shows Johto off, with what it needs. Screenshots go to test-artifacts/johto
 * (gitignored: ROM content, never commit).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import type { Registries } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { mainCanvasStats, pageDriver, waitForScene } from '../../packages/cli/src/browser.ts';
import { johtoFullFiles, johtoPack, johtoSlice } from '../johto-rom.ts';
import { PACK_DATA_PATH } from '../../packages/app/src/store.ts';
import { romSlice, typedName } from '../rom.ts';
import { runReplay } from './replay.ts';
import { openData } from './save.ts';
import { appStrings } from './words.ts';
import { seedHgssAddon, seedRomImport } from './seed.ts';

test.describe.configure({ mode: 'serial' });
test.skip(!process.env.OPENSINNOH_NDS_ROM || !process.env.OPENSINNOH_HGSS_ROM, 'OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM are needed');

const SHOTS = 'test-artifacts/johto';
const trip = readFileSync(join(import.meta.dirname, '../johto-replays/j1-trip.replay'), 'utf8');
/** j1-trip up to Route 29's first grass (the arrival, Elm's partner, the walk west), then a battle there by day. */
const REPLAY = `${trip.slice(0, trip.indexOf('# Route 29 by morning'))}+0 wild battle
until wild platinum:SPECIES_PIDGEY left right 6000
+0 screenshot route-29-battle
battle auto 9000
until idle
`;

const errand = readFileSync(join(import.meta.dirname, '../johto-replays/j2-errand.replay'), 'utf8');
/** j2-errand from one of its lines (`from`, after `section`) up to the comment `to`. */
const part = (section: string, from: string, to: string) => {
  const s = errand.slice(errand.indexOf(section), errand.indexOf(to));
  return s.slice(s.indexOf(from));
};
const START = `party 0 platinum:SPECIES_INFERNAPE 70 platinum:MOVE_FLAMETHROWER
party 1 platinum:SPECIES_BIBAREL 50 platinum:MOVE_FLASH
set flag platinum:FLAG_GAME_COMPLETED true
date 2009-03-22 12:00
`;
/** The police scene in Elm's lab (j2-errand's), with the naming screen. */
const NAMING = `${START}set var johto:VAR_JOHTO 3
set var hgss:VAR_SCENE_ELMS_LAB 3
set flag hgss:FLAG_HIDE_NEW_BARK_RIVAL true
set flag hgss:FLAG_HIDE_ELMS_LAB_OFFICER false
warp hgss:MAP_NEW_BARK 684 394 up
+0 wild flee
until idle
${part('# back to the lab', '+0 press up\nuntil state player.zone "hgss:MAP_NEW_BARK_ELMS_LAB_1F"', '# north again').replace('until app naming 600\n', 'until app naming 600\n+30 screenshot thief-name\n')}`;
/** The gatehouse, Violet City and its Pokémon Center, then Sprout Tower's door and first floor. */
const VIOLET = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_ROUTE_31_VIOLET_GATEHOUSE 8 7 left
+0 wild flee
until idle
${part('# the gatehouse: the friend', '+0 press left', '# the edge of what').replace("# Violet City's", "+0 screenshot violet-city\n# Violet City's")}until idle
+0 screenshot violet-center-door
`;
const TOWER = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_VIOLET 487 236 up
+0 wild flee
until idle
+0 screenshot sprout-tower
${part('# Sprout Tower, first floor', '+0 press up\nuntil position 487 230', '+0 press up\nuntil position 15 21')}+0 screenshot sprout-tower-1f
`;

let page: Page;
let registries: Registries;
/** The game's boot (the page to a ready game), ms: with the add-on and Johto on, and Platinum alone. */
const boot = { addon: 0, base: 0 };
/**
 * The add-on's budget (docs/performance.md): its PackData JSON (read and checked at every boot, Johto on or off) and
 * its assets in the browser's storage. Measured at hgss-16: 21.9 MB of JSON, 75.5 MB of assets.
 */
const BUDGET = { jsonMB: 24, assetsMB: 80, bootExtraMs: 4000 };
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop' && info.project.name !== 'phone', 'desktop and phone');
  test.setTimeout(300_000);
  registries = loadGamePacks([romSlice().pack, johtoSlice(), johtoPack()]).registries;
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor });
  await context.routeWebSocket(/./, () => {});
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedRomImport(page);
  await seedHgssAddon(page);
  // Johto on, as Options › Data leaves it.
  await page.evaluate(() => localStorage.setItem('lantern-nds:mods', JSON.stringify(['johto'])));
  const t0 = Date.now();
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  boot.addon = Date.now() - t0;
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['platinum', 'hgss', 'johto']);
});

test.afterAll(async () => {
  await page?.context().close();
});

test('with the add-on, Options › Data lists Johto, on, with what it is', async () => {
  await openData(page);
  await expect(page.locator('[data-setting="mod/johto"]')).toHaveCount(1);
  await expect(page.locator('[data-setting="mod/johto"] .options-value')).not.toHaveText('');
  // What it is shows on its row on a phone too, and is what its switch is described by.
  const words = appStrings().options;
  await expect(page.locator('[data-setting="mod/johto"] .desc')).toHaveText(words.adventures.johto!);
  const size = page.viewportSize()!;
  for (const viewport of [{ width: 402, height: 874 }, size]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.openSinnohGame!.advance(2));
    await expect(page.locator('.os-options[data-layout]')).toHaveCount(viewport === size ? 0 : 1);
    await expect(page.locator('[data-setting="mod/johto"] .desc')).toHaveCSS('position', 'static');
  }
  await expect(page.locator('[data-setting="mod/johto"]').getByRole('switch', { name: 'Johto' })).toHaveAccessibleDescription(words.adventures.johto!);
  await expect(page.getByRole('region', { name: words.groups.adventures })).toHaveAccessibleDescription(words.adventuresNote);
  await page.keyboard.press('Escape');
});

test("the Canalave sailor, the boat to New Bark, and a battle on Route 29 in Platinum's scene with Johto's music", async () => {
  test.setTimeout(600_000);
  const result = await runReplay(pageDriver(page, SHOTS, test.info().project.name), REPLAY, {
    registries,
    name: 'johto.replay',
    seed: 1,
    repeat: false,
    beforeLineAt: ['screenshot'],
    async beforeLine(line) {
      if (line.action.type !== 'screenshot') return;
      // The battle is up: Platinum's scene (its backdrop of the same name), the band's level, Johto's battle music.
      const seen = await page.evaluate(() => {
        const app = window.openSinnohApp!;
        const b = app.game.battleSetup()!;
        const view = window.openSinnohGame!.battleView()!;
        return { background: b.background, enemy: view.battlers.filter((x) => x.side === 'enemy').map((x) => [x.species, x.level]), zone: app.game.state.player.zone };
      });
      expect(seen.zone).toBe('hgss:MAP_ROUTE_29');
      expect(seen.background).toBe('platinum:BACKGROUND_PLAIN');
      expect(seen.enemy[0]![1]).toBeGreaterThanOrEqual(40);
      await waitForScene(page);
    },
  });
  expect(result.error).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(errors).toEqual([]);
});

async function play(name: string, text: string, at: Record<string, () => Promise<void>> = {}) {
  const result = await runReplay(pageDriver(page, SHOTS, test.info().project.name), text, {
    registries,
    name,
    seed: 1,
    repeat: false,
    beforeLineAt: ['screenshot'],
    async beforeLine(line) {
      if (line.action.type !== 'screenshot') return;
      await at[line.action.name]?.();
      await waitForScene(page);
      // The field is drawn, read from the canvas: under load a phone screenshot can miss the WebGL frame and come out black.
      // Morty's Gym is nearly all black.
      const lit = line.action.name === 'ecruteak-gym' ? 0.004 : 0.02;
      if (line.action.name !== 'thief-name') expect((await mainCanvasStats(page)).litShare, line.action.name).toBeGreaterThan(lit);
    },
  });
  expect(result.error).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(errors).toEqual([]);
}

test("the police ask the thief's name on Platinum's naming screen: he has his own, Barry keeps his", async () => {
  test.setTimeout(600_000);
  await play('johto-naming.replay', NAMING, {
    'thief-name': async () => {
      const app = await page.evaluate(() => window.openSinnohApp!.game.app());
      expect(app).toMatchObject({ app: 'naming', noIcon: true });
      await expect(page.locator('.naming-icon')).toHaveCount(0);
    },
  });
  const { names, rival } = await page.evaluate(() => {
    const { game } = window.openSinnohApp!;
    return { names: game.state.names, rival: game.registries.texts.get('platinum:RowanIntro_Text_RivalChoiceBarry' as never)!.text };
  });
  expect(names).toMatchObject({ rival, extra: { 'hgss:rival': typedName(loadGamePacks([romSlice().pack]).registries, 'Soren') } });
});

test('Violet City: the gatehouse, the town and its Pokémon Center, and Sprout Tower', async () => {
  test.setTimeout(600_000);
  const zone = (id: string) => async () => expect(await page.evaluate(() => window.openSinnohApp!.game.state.player.zone)).toBe(id);
  await play('johto-violet.replay', VIOLET, { 'violet-city': zone('hgss:MAP_VIOLET'), 'violet-center-door': zone('hgss:MAP_VIOLET') });
  await play('johto-tower.replay', TOWER, { 'sprout-tower': zone('hgss:MAP_VIOLET'), 'sprout-tower-1f': zone('hgss:MAP_SPROUT_TOWER_1F') });
});

test('Dark Cave is dark around the player until Flash', async () => {
  test.setTimeout(300_000);
  const w = registries.zones.get('hgss:MAP_DARK_CAVE_ROUTE_31_SIDE')!.events.warps[0]!;
  const dark = () => page.evaluate(() => window.openSinnohApp!.game.world.view().darkness);
  await play('johto-cave.replay', `${START}warp hgss:MAP_DARK_CAVE_ROUTE_31_SIDE ${w.x} ${w.z - 1} up\n+0 wild flee\nuntil idle\n+0 screenshot dark-cave\n+0 field move 1 platinum:MOVE_FLASH\nadvance text\nuntil idle\n+0 screenshot dark-cave-flash\n`, {
    'dark-cave': async () => expect(await dark()).toEqual({ radius: 32 }),
    'dark-cave-flash': async () => expect(await dark()).toBeNull(),
  });
});

/** Violet Gym from its door, Sprout Tower climbed (its guide is off the plate): the elevator up, in front of the first Bird Keeper; Route 32's Center; the Ruins outside. */
const GYM = `${START}set var johto:VAR_JOHTO 4
set flag hgss:FLAG_HIDE_VIOLET_GYM_GYM_GUY_AFTER_SPROUT true
set flag hgss:FLAG_HIDE_VIOLET_GYM_GYM_GUY_BEFORE_SPROUT false
warp hgss:MAP_VIOLET 479 259 up
+0 wild flee
until idle
+0 screenshot violet-gym-door
+0 press up
until state player.zone "hgss:MAP_VIOLET_GYM" 600
+0 release up
until idle 1200
+0 screenshot violet-gym
+0 press up
until state player.y 496 600
+0 release up
+0 press up
until position 15 18 300
+0 release up
until idle
+0 screenshot violet-gym-top
`;
const place = (zone: string, x: number, z: number, shot: string) => `${START}set var johto:VAR_JOHTO 4\nwarp ${zone} ${x} ${z} down\n+0 wild flee\nuntil idle\n+0 screenshot ${shot}\n`;

test("Violet Gym's elevator, Route 32 and the Ruins of Alph outside", async () => {
  test.setTimeout(600_000);
  await play('johto-gym.replay', GYM);
  await play('johto-r32.replay', place('hgss:MAP_ROUTE_32', 468, 419, 'route-32-center'));
  await play('johto-alph.replay', place('hgss:MAP_RUINS_OF_ALPH', 441, 290, 'ruins-of-alph'));
});

/** A press of A, and what it opens. */
const A = '+1 press a\n+1 release a\n';
const AZALEA = `${START}set var johto:VAR_JOHTO 4
give item hgss:ITEM_APRICORN_BOX
warp hgss:MAP_AZALEA 396 454 up
until idle
+0 screenshot azalea
${A}until message 300
advance message 300
+48 screenshot apricorn-tree
advance text 600
until idle 600
+0 assert state apricorns.box[5] 1
`;
const KURT = `${START}set var johto:VAR_JOHTO 4
set flag hgss:FLAG_BEAT_AZALEA_ROCKETS true
set flag hgss:FLAG_UNK_077 true
set flag hgss:FLAG_UNK_07C true
set var hgss:VAR_UNK_4080 4
set state apricorns {"box":[2,0,1,0,0,12,0],"picked":[],"kurt":null}
warp hgss:MAP_AZALEA_KURT_HOUSE 4 5 up
until idle
${A}until message 300
advance text 2000
until menu 600
+12 screenshot kurt-apricorns
+1 press b
+1 release b
advance text 600
until idle 600
`;
/** Azalea Gym from its door: the first Spinarak's rope, halfway and at its end. */
const AZALEA_GYM = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_AZALEA_GYM 3 33 up
until idle
+0 screenshot azalea-gym
+0 press up
+30 release up
+30 screenshot azalea-gym-ride
until idle
+0 assert position hgss:MAP_AZALEA_GYM 9 23
+0 screenshot azalea-gym-platform
`;
const ILEX = `party 0 platinum:SPECIES_INFERNAPE 70 platinum:MOVE_CUT
set flag platinum:FLAG_GAME_COMPLETED true
set var johto:VAR_JOHTO 4
set state badges ["hgss:BADGE_ZEPHYR","hgss:BADGE_HIVE"]
warp hgss:MAP_ILEX_FOREST 16 65 up
+0 wild flee
until idle
+0 screenshot ilex-tree
+0 press up
until position 16 63 600
+0 release up
until idle
${A}advance text 6000
${A}advance text 2000
until idle 3000
+0 press up
until position 16 57 600
+0 release up
until idle
+0 screenshot ilex-shrine
`;

test("Union Cave, the Slowpoke Well, Azalea's Apricorn tree, Kurt's list, the Gym's Spinarak and Ilex Forest's tree", async () => {
  test.setTimeout(900_000);
  await play('johto-union.replay', place('hgss:MAP_UNION_CAVE_1F', 27, 42, 'union-cave'));
  await play('johto-well.replay', place('hgss:MAP_SLOWPOKE_WELL_B1F', 27, 19, 'slowpoke-well'));
  await play('johto-azalea.replay', AZALEA);
  await play('johto-kurt.replay', KURT);
  await play('johto-azalea-gym.replay', AZALEA_GYM);
  await play('johto-ilex.replay', ILEX);
});

/** The Department Store's lift: its panel's floors, and up to the fifth. */
const LIFT = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_GOLDENROD_DEPARTMENT_STORE_1F 19 3 up
until idle
+0 press up
until state player.zone "hgss:MAP_GOLDENROD_DEPARTMENT_STORE_ELEVATOR" 600
+0 release up
until idle
+0 press left
until position 2 6 300
+0 release left
until idle
+0 press left
+2 release left
until idle
${A}until message 300
advance text 600
until menu 600
+12 screenshot goldenrod-lift
+4 press a
+1 release a
advance text 1200
until idle 1800
`;

/** Bibarel left with the couple: it stands in the house's yard. */
const DAY_CARE = `${START}party 2 platinum:SPECIES_LUXRAY 66
set var johto:VAR_JOHTO 4
set var hgss:VAR_UNK_408E 5
warp hgss:MAP_ROUTE_34_DAYCARE 3 7 up
until idle
${A}until message 300
advance text 900
advance text 6000
${A}until message 300
advance text 600
until app party 1200
+1 tap slot:1
+1 tap menu:0
until app none 600
advance text 1200
advance text 6000
+1 press b
+1 release b
until message 300
advance text 1200
until idle 900
+0 screenshot day-care
`;

test("Route 34, the Day Care's yard, Goldenrod with its lift and Whitney's Gym, and Route 35", async () => {
  test.setTimeout(900_000);
  await play('johto-r34.replay', place('hgss:MAP_ROUTE_34', 368, 419, 'route-34'));
  await play('johto-daycare.replay', DAY_CARE);
  await play('johto-goldenrod.replay', place('hgss:MAP_GOLDENROD', 352, 372, 'goldenrod'));
  await play('johto-goldenrod-north.replay', place('hgss:MAP_GOLDENROD', 346, 352, 'goldenrod-radio-tower'));
  await play('johto-lift.replay', LIFT);
  const door = registries.zones.get('hgss:MAP_GOLDENROD_GYM')!.events.warps[0]!;
  await play('johto-goldenrod-gym.replay', place('hgss:MAP_GOLDENROD_GYM', door.x, door.z - 1, 'goldenrod-gym'));
  await play('johto-r35.replay', place('hgss:MAP_ROUTE_35', 361, 277, 'route-35'));
});

/** The Dance Theater: Team Rocket's Grunt bothers the Kimono Girl as the player comes in. */
const THEATER = `${START}warp hgss:MAP_ECRUTEAK_DANCE_THEATER 7 13 up
until message 600
+30 screenshot dance-theater
`;
/** Morty's Gym once he is back in it: the fog, and the first Medium's candle, which lights the floor at her feet. */
const ECRUTEAK_GYM = `${START}set var johto:VAR_JOHTO 4
set var hgss:VAR_UNK_4079 2
set flag hgss:FLAG_UNK_247 true
warp hgss:MAP_ECRUTEAK_GYM 16 49 up
+0 wild flee
until idle
+0 press up
until position 16 42 600
+0 release up
until idle
+0 screenshot ecruteak-gym
`;
/** The Burned Tower's basement, a step before the beasts. */
const BEASTS = `${START}set var johto:VAR_JOHTO 4
set flag hgss:FLAG_HIDE_BURNED_TOWER_B1F_RAIKOU false
set flag hgss:FLAG_HIDE_BURNED_TOWER_B1F_ENTEI false
set flag hgss:FLAG_HIDE_BURNED_TOWER_B1F_SUICUNE false
warp hgss:MAP_BURNED_TOWER_B1F 21 16 left
until idle
+0 screenshot burned-tower-beasts
`;

test("Route 36's tree, Ecruteak City with its theater, the Burned Tower and Morty's Gym in the dark", async () => {
  test.setTimeout(900_000);
  await play('johto-r36.replay', place('hgss:MAP_ROUTE_36', 415, 248, 'route-36-tree'));
  await play('johto-r37.replay', place('hgss:MAP_ROUTE_37', 393, 206, 'route-37'));
  await play('johto-ecruteak.replay', place('hgss:MAP_ECRUTEAK', 397, 176, 'ecruteak'));
  await play('johto-ecruteak-tower.replay', place('hgss:MAP_ECRUTEAK', 377, 151, 'ecruteak-burned-tower'));
  await play('johto-theater.replay', THEATER);
  await play('johto-burned.replay', place('hgss:MAP_BURNED_TOWER_1F', 15, 24, 'burned-tower'));
  await play('johto-beasts.replay', BEASTS);
  await play('johto-ecruteak-gym.replay', ECRUTEAK_GYM);
});

/** On Route 41 beside a whirlpool, on the water. */
const SEA = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_ROUTE_41 219 332 left
set state playerState "surf"
+0 wild flee
until idle
+0 screenshot route-41-whirlpool
`;
/** The Lighthouse's top with Jasmine beside Ampharos. */
const LIGHT_ROOM = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_OLIVINE_LIGHTHOUSE_LIGHT_ROOM 7 9 up
until idle
+0 screenshot lighthouse-ampharos
`;
/** The winch of Chuck's Gym turned: the waterfall stops. */
const WINCH = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_CIANWOOD_GYM 10 3 up
until idle
${A}advance text 6000
${A}until message 300
${A}until state mapFeatures.winch true 600
+75 screenshot cianwood-gym-drying
until idle 3000
+0 screenshot cianwood-gym-winch
`;

test("Moomoo Farm, Olivine City with its Lighthouse, the sea, Cianwood City, Chuck's waterfall and Jasmine's Gym", async () => {
  test.setTimeout(900_000);
  await play('johto-stable.replay', place('hgss:MAP_ROUTE_39_MOOMOO_FARM_STABLE', 7, 7, 'moomoo-stable'));
  await play('johto-r39.replay', place('hgss:MAP_ROUTE_39', 263, 190, 'route-39'));
  await play('johto-olivine.replay', place('hgss:MAP_OLIVINE', 278, 259, 'olivine'));
  await play('johto-olivine-lighthouse.replay', place('hgss:MAP_OLIVINE', 301, 266, 'olivine-lighthouse'));
  await play('johto-light-room.replay', LIGHT_ROOM);
  await play('johto-r40.replay', place('hgss:MAP_ROUTE_40', 247, 277, 'route-40'));
  await play('johto-r41.replay', SEA);
  await play('johto-cianwood.replay', place('hgss:MAP_CIANWOOD', 176, 368, 'cianwood'));
  await play('johto-cianwood-gym.replay', place('hgss:MAP_CIANWOOD_GYM', 13, 12, 'cianwood-gym'));
  await play('johto-winch.replay', WINCH);
  await play('johto-olivine-gym.replay', place('hgss:MAP_OLIVINE_GYM', 6, 15, 'olivine-gym'));
});

/** Team Rocket's toll at Route 43's gate. */
const TOLL = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_ROUTE_43_GATEHOUSE 5 11 up
until message 900
+30 screenshot route-43-toll
advance text 3000
until idle 900
`;
/** On the Lake of Rage before the red Gyarados. */
const RED = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_LAKE_OF_RAGE 525 74 up
set state playerState "surf"
+0 wild flee
until idle
+0 screenshot lake-red-gyarados
`;
/** Lance on its shore; he and his Dragonite rise into the sky once the player helps. */
const LANCE = `${START}set var johto:VAR_JOHTO 4
set flag hgss:FLAG_HIDE_LAKE_OF_RAGE_LANCE false
warp hgss:MAP_LAKE_OF_RAGE 528 84 up
+0 wild flee
until idle
${A}advance text 3000
+0 screenshot lake-lance
${`${A}+28 release a\n`.repeat(20)}+0 screenshot lake-lance-cut-in
+50 screenshot lake-lance-flight
advance text 6000
until idle 3000
`;
/** The lake on a Wednesday, the hideout cleared: the water stands low. */
const LOW = `${START.replace('2009-03-22', '2009-03-25')}
set var johto:VAR_JOHTO 4
set flag hgss:FLAG_ROCKET_HIDEOUT_CLEARED true
warp hgss:MAP_LAKE_OF_RAGE 530 84 up
+0 wild flee
until idle
+0 screenshot lake-low-water
`;
/** The hideout's first floor: the Persian's alarm, its light red, and a Voltorb under the floor. */
const ALARM = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_TEAM_ROCKET_HEADQUARTERS_B1F 45 4 left
+0 wild flee
until idle
+0 screenshot hideout-b1f
+0 press left
+50 release left
+102 screenshot hideout-alarm
`;
const TRAP = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_TEAM_ROCKET_HEADQUARTERS_B1F 16 15 down
+0 wild flee
until idle
+0 screenshot hideout-floor
+0 press down
+20 release down
+15 screenshot hideout-trap
`;
/** A lower floor once Lance has spoken there. */
const hideout = (floor: string, x: number, z: number, shot: string) =>
  place(`hgss:MAP_TEAM_ROCKET_HEADQUARTERS_${floor}`, x, z, shot).replace('\nwarp', '\nset var hgss:VAR_UNK_40A9 1\nset var hgss:VAR_UNK_40AC 1\nwarp');
/** Mahogany's Gym: an ice block on its way, and the leader's room. */
const ICE_BLOCK = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_MAHOGANY_GYM_ROOM_2 2 10 right
+0 wild flee
until idle
+0 press right
+22 release right
+0 screenshot mahogany-gym-block
until idle 900
+0 screenshot mahogany-gym-frozen
`;
/** Over a whirlpool of Route 41. */
const WHIRLPOOL = `${START}set var johto:VAR_JOHTO 4
set state party[0].moves ["platinum:MOVE_WHIRLPOOL","platinum:MOVE_SURF"]
set state party[0].pp [15,15]
set state party[0].ppUps [0,0]
set state badges ["hgss:BADGE_GLACIER"]
warp hgss:MAP_ROUTE_41 217 332 left
set state playerState "surf"
+0 wild flee
until idle
${A}advance text 6000
${A}advance text 1800
+140 screenshot route-41-whirlpool-crossed
until idle 1800
`;

test("Route 42, Mt. Mortar, Mahogany Town, the Lake of Rage, Team Rocket's hideout, Pryce's Gym and a whirlpool crossed", async () => {
  test.setTimeout(900_000);
  await play('johto-r42.replay', place('hgss:MAP_ROUTE_42', 434, 174, 'route-42'));
  await play('johto-mortar.replay', place('hgss:MAP_MOUNT_MORTAR_1F_ENTRANCE', 21, 43, 'mount-mortar'));
  await play('johto-mahogany.replay', place('hgss:MAP_MAHOGANY', 526, 176, 'mahogany'));
  await play('johto-souvenirs.replay', place('hgss:MAP_MAHOGANY_SOUVENIR_SHOP', 5, 6, 'souvenir-shop'));
  await play('johto-r43.replay', place('hgss:MAP_ROUTE_43', 537, 126, 'route-43'));
  await play('johto-toll.replay', TOLL);
  await play('johto-red.replay', RED);
  await play('johto-lance.replay', LANCE);
  await play('johto-low.replay', LOW);
  await play('johto-alarm.replay', ALARM);
  await play('johto-trap.replay', TRAP);
  await play('johto-hideout-b2f.replay', hideout('B2F', 30, 16, 'hideout-b2f'));
  await play('johto-hideout-electrode.replay', hideout('B2F', 20, 13, 'hideout-electrode'));
  await play('johto-hideout-b3f.replay', hideout('B3F', 23, 17, 'hideout-b3f'));
  await play('johto-ice.replay', ICE_BLOCK);
  await play('johto-pryce.replay', place('hgss:MAP_MAHOGANY_GYM_LEADER_ROOM', 6, 7, 'mahogany-gym-pryce'));
  await play('johto-whirlpool.replay', WHIRLPOOL);
  await play('johto-whirl.replay', place('hgss:MAP_WHIRL_ISLANDS_1F', 37, 22, 'whirl-islands'));
});

/** Goldenrod while Team Rocket holds the Radio Tower, the player in their uniform or not. */
const TAKEOVER = `${START}set var johto:VAR_JOHTO 4
set var hgss:VAR_SCENE_ROCKET_TAKEOVER 4
set flag hgss:FLAG_ROCKET_TAKEOVER_ACTIVE true
`;
const taken = (zone: string, x: number, z: number, shot: string, more = '') => `${TAKEOVER}${more}warp hgss:MAP_${zone} ${x} ${z} up\n+0 wild flee\nuntil idle\n+0 screenshot ${shot}\n`;
/** The underground's switches: the green one moves its shutters. */
const SWITCHES = `${taken('GOLDENROD_TUNNEL_B2F', 9, 9, 'tunnel-switches')}${A}until idle 900
+0 screenshot tunnel-switches-green
`;
test("Goldenrod and its Radio Tower under Team Rocket, the uniform, the underground's shutters, Route 44 and the Ice Path", async () => {
  test.setTimeout(900_000);
  await play('johto-rockets.replay', taken('GOLDENROD', 342, 352, 'goldenrod-rockets'));
  await play('johto-uniform.replay', taken('GOLDENROD', 350, 372, 'goldenrod-uniform', 'set flag hgss:FLAG_SYS_ROCKET_COSTUME true\n'));
  await play('johto-tower-3f.replay', taken('GOLDENROD_RADIO_TOWER_3F', 22, 13, 'radio-tower-3f'));
  await play('johto-tower-5f.replay', taken('GOLDENROD_RADIO_TOWER_5F', 6, 11, 'radio-tower-5f'));
  await play('johto-tower-deck.replay', taken('GOLDENROD_RADIO_TOWER_OBSERVATION_DECK', 7, 5, 'radio-tower-deck'));
  await play('johto-switches.replay', SWITCHES);
  await play('johto-warehouse.replay', taken('GOLDENROD_TUNNEL_WAREHOUSE', 20, 12, 'tunnel-warehouse'));
  await play('johto-r44.replay', place('hgss:MAP_ROUTE_44', 580, 186, 'route-44'));
  await play('johto-ice-1f.replay', place('hgss:MAP_ICE_PATH_1F', 55, 27, 'ice-path-1f'));
  await play('johto-ice-b1f.replay', place('hgss:MAP_ICE_PATH_B1F', 11, 12, 'ice-path-b1f'));
  await play('johto-ice-b2f.replay', place('hgss:MAP_ICE_PATH_B2F', 14, 15, 'ice-path-b2f'));
  await play('johto-ice-edge.replay', place('hgss:MAP_ICE_PATH_1F', 55, 37, 'ice-path-blackthorn-edge'));
});

/** Blackthorn's Gym: onto the first gondola, which rides off with the player. */
const GONDOLA = `${START}set var johto:VAR_JOHTO 4
warp hgss:MAP_BLACKTHORN_GYM 13 82 up
until idle
+0 screenshot blackthorn-gym
+0 press up
until position 13 80 600
+0 release up
+40 screenshot blackthorn-gondola
`;
/** Bell Tower's roof with the Clear Bell: the dancers, Ho-Oh's flight and its landing in front of the player. */
const HO_OH = `${START}set var johto:VAR_JOHTO 4
set var hgss:VAR_UNK_40FA 1
set flag hgss:FLAG_HIDE_BELL_TOWER_HO_OH true
warp hgss:MAP_BELL_TOWER_ROOF 15 24 up
+0 wild flee
until idle
+0 screenshot bell-tower-roof
+0 press up
until position 15 20 1200
+0 release up
advance text 9000
+0 press up
until position 15 17 1200
+0 release up
advance text 9000
until idle 9000
+0 screenshot ho-oh
# Off the roof: its temporary variables are not kept by a save.
+0 press down
until state player.zone "hgss:MAP_BELL_TOWER_10F" 1200
+0 release down
until idle
`;
test("Blackthorn City, its Gym's gondolas, the Dragon's Den, Routes 45 and 46, Bell Tower with Ho-Oh, and Lugia", async () => {
  test.setTimeout(900_000);
  // The leaves over the roof are red and gold.
  const leaves = Buffer.from(johtoFullFiles().find(([path]) => path.endsWith('scenes/legend/leaves-near-0.png'))![1]);
  const rgba = inflateSync(leaves.subarray(leaves.indexOf('IDAT') + 4));
  expect(rgba.some((v, i) => i % (256 * 4 + 1) % 4 === 1 && v > 200)).toBe(true);
  await play('johto-blackthorn.replay', place('hgss:MAP_BLACKTHORN', 668, 158, 'blackthorn'));
  await play('johto-gondola.replay', GONDOLA);
  await play('johto-den.replay', place('hgss:MAP_DRAGONS_DEN', 28, 52, 'dragons-den'));
  // The elder's questions are past: his scene starts by itself.
  await play('johto-shrine.replay', place('hgss:MAP_DRAGONS_DEN_SHRINE', 6, 12, 'dragons-den-shrine').replace('warp', 'set var hgss:VAR_UNK_40C3 1\nwarp'));
  await play('johto-r45.replay', place('hgss:MAP_ROUTE_45', 650, 199, 'route-45'));
  await play('johto-r46.replay', place('hgss:MAP_ROUTE_46', 628, 331, 'route-46'));
  await play('johto-bell-tower.replay', place('hgss:MAP_BELL_TOWER_1F', 9, 12, 'bell-tower-1f'));
  await play('johto-ho-oh.replay', HO_OH);
  await play('johto-lugia.replay', place('hgss:MAP_WHIRL_ISLANDS_B3F_LUGIA_CAVE', 16, 24, 'lugia').replace('24 down', '24 up'));
});

/** The Hall of Fame, whose scene starts by itself; the credits' pages, a border's change, a small scene, THE END and the card; CONTINUE. */
const CREDITS = `${START}set var johto:VAR_JOHTO 4
set flag hgss:FLAG_HIDE_ELMS_LAB_OFFICER true
warp hgss:MAP_POKEMON_LEAGUE_HALL_OF_FAME 6 20 up
+0 wild flee
until message 3000
advance text 9000
+0 assert app hall-of-fame
+1500 press a
+1 release a
until app league-credits 600
+60 screenshot credits-title
until state app.scene 1 4000
+3 screenshot credits-clouds
+200 screenshot credits-staff
until state app.scene 3 4000
+400 screenshot credits-scene
until state app.end 1 9000
+30 screenshot credits-end
+30 press a
+1 release a
+150 screenshot credits-card
until app none 1200
+0 reset
until message 1200
+0 screenshot elms-lab-champion
advance text 6000
until idle
+0 assert state leagues["hgss"].total 1
`;
test("Routes 27 and 26, Tohjo Falls, Victory Road, the League, HeartGold's credits and Elm's lab after them", async () => {
  test.setTimeout(900_000);
  await play('johto-r27.replay', place('hgss:MAP_ROUTE_27', 830, 398, 'route-27'));
  await play('johto-tohjo.replay', place('hgss:MAP_TOHJO_FALLS', 27, 22, 'tohjo-falls'));
  await play('johto-r26.replay', place('hgss:MAP_ROUTE_26', 918, 330, 'route-26'));
  await play('johto-gate.replay', place('hgss:MAP_ROUTE_22_POKEMON_LEAGUE_RECEPTION_GATE', 11, 18, 'reception-gate'));
  await play('johto-road-1f.replay', place('hgss:MAP_VICTORY_ROAD_1F', 43, 53, 'victory-road-1f'));
  await play('johto-road-3f.replay', place('hgss:MAP_VICTORY_ROAD_3F', 38, 24, 'victory-road-3f'));
  await play('johto-plateau.replay', place('hgss:MAP_INDIGO_PLATEAU', 912, 204, 'indigo-plateau'));
  await play('johto-hall.replay', place('hgss:MAP_POKEMON_LEAGUE_ENTRANCE', 11, 15, 'league-hall'));
  for (const [who, z] of [['WILL', 22], ['KOGA', 22], ['BRUNO', 22], ['KAREN', 22], ['LANCE', 28]] as const) await play(`johto-${who.toLowerCase()}.replay`, place(`hgss:MAP_POKEMON_LEAGUE_${who}_ROOM`, 6, z, `league-${who.toLowerCase()}`).replace('down', 'up'));
  await play('johto-credits.replay', CREDITS);
});

const SINNOH = ['COAL', 'FOREST', 'COBBLE', 'FEN', 'RELIC', 'MINE', 'ICICLE', 'BEACON'].map((b) => `platinum:BADGE_ID_${b}`);
const JOHTO = ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG', 'STORM', 'MINERAL', 'GLACIER', 'RISING'].map((b) => `hgss:BADGE_${b}`);
const cardAt = (badges: string[], shot: string) => `${START}set state badges ${JSON.stringify(badges)}
warp hgss:MAP_VIOLET 497 273 down
until idle
+0 press x
+2 release x
until app start-menu 60
+2 tap entry:2
until app trainer-card 60
+20 screenshot ${shot}
`;

for (const style of ['original', 'modern'] as const)
  test(`the trainer card: Sinnoh's eight badges, and Johto's on their own page (${style} menus)`, async () => {
    test.setTimeout(300_000);
    await page.evaluate((s) => localStorage.setItem('lantern-nds:menu-style', s), style);
    await page.reload();
    await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
    const cased = page.locator('[data-screen="trainer-card"] .badge-case');
    const turn = page.locator('[data-screen="trainer-card"] .case-turn');
    // No Johto badge yet: the card is Platinum's own.
    await play('johto-card-none.replay', cardAt(SINNOH, `card-${style}-none`), {
      [`card-${style}-none`]: async () => {
        await expect(cased).toHaveAttribute('aria-label', '8 / 8');
        await expect(turn).toHaveCount(0);
      },
    });
    await play('johto-card.replay', cardAt([...SINNOH, 'hgss:BADGE_ZEPHYR'], `card-${style}`), {
      [`card-${style}`]: async () => {
        await expect(cased).toHaveAttribute('aria-label', '8 / 8');
        await expect(turn).toHaveText('Johto');
      },
    });
    const box = (await turn.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(test.info().project.name === 'phone' ? 40 : 24);
    // The replay page has no clock of its own: the driver steps it.
    const driver = pageDriver(page, SHOTS, test.info().project.name);
    const tap = async (l: typeof turn) => {
      await l.click();
      await driver.advance(3);
    };
    await tap(turn);
    await expect(cased).toHaveAttribute('aria-label', 'Johto: 1 / 8');
    // The badge is HeartGold's own picture; the seven others are empty slots.
    await expect(cased.locator('.badge-slot.got.rom canvas')).toHaveCount(1);
    await expect(cased.locator('.badge-slot.empty')).toHaveCount(7);
    await expect(cased.locator('.badge-name')).toHaveText(['Zephyr']);
    await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-card-${style}-johto.png` });
    // Back to Sinnoh's page by the d-pad, and out by the case's button.
    await driver.press('left');
    await driver.advance(1);
    await driver.release('left');
    await driver.advance(1);
    await expect(cased).toHaveAttribute('aria-label', '8 / 8');
    await tap(turn);
    await tap(cased.locator('.case-button'));
    await expect(page.locator('[data-screen="trainer-card"]')).toHaveCount(0);
    await play('johto-card-all.replay', cardAt([...SINNOH, ...JOHTO], `card-${style}-all`), {
      [`card-${style}-all`]: async () => {
        await tap(turn);
        await expect(cased).toHaveAttribute('aria-label', 'Johto: 8 / 8');
        await expect(cased.locator('.badge-slot.got.rom canvas')).toHaveCount(8);
        await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-card-${style}-johto-all.png` });
      },
    });
    expect(errors).toEqual([]);
  });

test('without the add-on, Options › Data lists Johto and the Fogbound Valley, off, with what they are and need', async ({ browser }, info) => {
  test.setTimeout(300_000);
  const use = info.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor });
  await context.routeWebSocket(/./, () => {});
  const plain = await context.newPage();
  try {
    await seedRomImport(plain);
    const t0 = Date.now();
    await plain.goto('/?replay');
    await plain.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
    boot.base = Date.now() - t0;
    expect(await plain.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['platinum']);
    await openData(plain);
    for (const id of ['fogbound-valley', 'johto']) {
      const row = plain.locator(`[data-setting="mod/${id}"]`);
      await expect(row).toContainText(appStrings().options.adventures[id]!);
      await expect(row.locator('.options-value')).toHaveAttribute('aria-disabled', 'true');
    }
    await expect(plain.locator('[data-setting="addon"]')).toContainText('Johto');
  } finally {
    await context.close();
  }
});

test('HeartGold added before the ROM page offered Johto: Johto stays off, its row says where to turn it on, and the switch is kept', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'the switch is the same on both');
  test.setTimeout(300_000);
  const words = appStrings();
  const context = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport });
  await context.routeWebSocket(/./, () => {});
  const old = await context.newPage();
  const loadOrder = () => old.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id));
  const stored = () => old.evaluate(() => [localStorage.getItem('lantern-nds:johto'), localStorage.getItem('lantern-nds:mods')]);
  /** Options › Data, Johto's row, YES. */
  const flip = async () => {
    await old.locator('[data-setting="mod/johto"] .options-value').click();
    await old.evaluate(() => window.openSinnohGame!.advance(2));
    await old.locator('[data-tap="settings:answer:yes"]').click();
    await old.evaluate(() => window.openSinnohGame!.advance(2));
  };
  try {
    await seedRomImport(old);
    await seedHgssAddon(old);
    await old.evaluate(() => localStorage.removeItem('lantern-nds:johto'));
    await old.goto('/?replay');
    await old.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
    expect(await loadOrder()).toEqual(['platinum', 'hgss']);
    expect(await stored()).toEqual(['off', null]);
    await openData(old);
    await expect(old.locator('[data-setting="addon"]')).toContainText(words.options.addonOn(false).replace('\n', ' '));
    await flip();
    await expect.poll(loadOrder, { timeout: 60_000 }).toEqual(['platinum', 'hgss', 'johto']);
    await expect.poll(stored).toEqual(['on', '["johto"]']);
    await openData(old);
    await flip();
    await expect.poll(loadOrder, { timeout: 60_000 }).toEqual(['platinum', 'hgss']);
    await expect.poll(stored).toEqual(['off', '[]']);
  } finally {
    await context.close();
  }
});

test('an update asks for HeartGold again: the mods that need it are off until it is back, then on again; the others stay on', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'the list is the same on both');
  test.setTimeout(300_000);
  const context = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport });
  await context.routeWebSocket(/./, () => {});
  const p = await context.newPage();
  const open = async () => {
    await p.goto('/?replay');
    await p.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
    return p.evaluate(() => window.openSinnohApp!.game.loadOrder.map((x) => x.id).sort());
  };
  /** The stored HeartGold import is of an older version now. */
  const outdate = () =>
    p.evaluate(async () => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as typeof import('../../packages/app/src/store.ts');
      const db = await store.openDb();
      await store.putMeta(db, { ...(await store.listImports(db)).find((m) => m.addon)!, importerVersion: 'hgss-0' });
      db.close();
    });
  try {
    await seedRomImport(p);
    await seedHgssAddon(p);
    await p.evaluate(() => localStorage.setItem('lantern-nds:mods', JSON.stringify(['johto', 'aurora-isle', 'fogbound-valley'])));
    expect(await open()).toEqual(['aurora-isle', 'fogbound-valley', 'hgss', 'johto', 'platinum']);
    // Johto turned off, as Options does it.
    await p.evaluate(() => {
      localStorage.setItem('lantern-nds:mods', JSON.stringify(['aurora-isle', 'fogbound-valley']));
      localStorage.setItem('lantern-nds:johto', 'off');
    });
    await outdate();
    for (let i = 0; i < 2; i++) expect(await open()).toEqual(['aurora-isle', 'platinum']);
    // The update's start removed the old import; the player adds the ROM.
    await seedHgssAddon(p);
    for (let i = 0; i < 2; i++) expect(await open()).toEqual(['aurora-isle', 'fogbound-valley', 'hgss', 'platinum']);
  } finally {
    await context.close();
  }
});

test("the add-on stays within its size budget, and its boot cost with Platinum's", () => {
  const files = johtoFullFiles();
  const json = files.find(([p]) => p === PACK_DATA_PATH)![1].length / 1e6;
  const assets = files.reduce((n, [p, b]) => (p === PACK_DATA_PATH ? n : n + b.length), 0) / 1e6;
  console.log(`hgss add-on: JSON ${json.toFixed(1)} MB, assets ${assets.toFixed(1)} MB; boot ${boot.addon} ms with it and Johto on, ${boot.base} ms without`);
  expect(json).toBeLessThan(BUDGET.jsonMB);
  expect(assets).toBeLessThan(BUDGET.assetsMB);
  expect(boot.addon - boot.base).toBeLessThan(BUDGET.bootExtraMs);
});
