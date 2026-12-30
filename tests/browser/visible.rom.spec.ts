/**
 * Nothing the game puts on a map is lost in it (OPENSINNOH_NDS_ROM; desktop, `pnpm test:visible`): every Platinum zone is
 * entered once, and the camera goes past each character, object, prop, lift, field effect and map feature's model there.
 * One that covers some pixels when it is drawn over everything, and none as it is drawn, lies under a floor or in a
 * wall, as the floor symbols of Hearthome Gym did. What the DS hides too is in `HIDDEN`, by the reason.
 *
 * It does not say that a thing looks right, or that nothing cuts it in half. It sees each only on the first moment of a new
 * game's visit (some 200 of the 3,555 characters and objects come later in the story), in the DS's look, from the zone's
 * own camera. The Distortion World's own props are not looked at.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type * as THREE from 'three';
import type { Id } from '@opensinnoh/core';
import type { FieldView, Registries, Vec3 } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { gridOffset, MapGrid } from '@opensinnoh/world';
import { romSlice } from '../rom.ts';
import { seedRomImport } from './seed.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');
test.skip(({ isMobile }) => isMobile, 'one viewport is enough for depth');

/** What does not show from its own place, by the reason: `<zone> actor <sprite> <local id>`, or another kind with its name and key. */
const HIDDEN = {
  // Goes when characters and effects are drawn nearer in depth, as on the DS.
  'sunk in the snow, until effect-depth': [
    'ACUITY_LAKEFRONT actor POKEBALL 0',
    ...[11, 12, 13, 14, 15, 16].map((n) => `ROUTE_216 actor POKEBALL ${n}`),
    ...[10, 11, 12, 16, 17, 18].map((n) => `ROUTE_217 actor POKEBALL ${n}`),
    'SNOWPOINT_CITY actor POKEBALL 11',
  ],
  'hides in the ground or in tall grass until the player comes by (MOVEMENT_TYPE_DISGUISE_*)': [
    ...[2, 3, 4].map((n) => `ROUTE_210_NORTH actor NINJA_BOY ${n}`),
    ...[0, 1, 4].map((n) => `ROUTE_210_SOUTH actor NINJA_BOY ${n}`),
    'ROUTE_211_EAST actor NINJA_BOY 1',
    'ROUTE_211_WEST actor NINJA_BOY 2',
    ...[4, 5].map((n) => `ROUTE_217 actor NINJA_BOY ${n}`),
  ],
  'behind a house or a tree': [
    'JUBILIFE_CITY actor POKEBALL 32',
    'ROUTE_206 actor POKEBALL 14',
    'ROUTE_224 actor POKEBALL 1',
    'ROUTE_225 actor CUT_TREE 16',
    'ROUTE_229 actor CUT_TREE 0',
    'SURVIVAL_AREA actor POKEBALL 9',
  ],
  'waits behind a door of the corridor': ['BATTLE_TOWER_CORRIDOR actor TEALA 0', 'BATTLE_TOWER_CORRIDOR_MULTI actor TEALA 0', 'BATTLE_TOWER_CORRIDOR_MULTI actor TEALA 1'],
  "stands past the walls of Diamond and Pearl's room, which Platinum does not use": ['HEARTHOME_CITY_DP_GYM_LEADER_ROOM actor FANTINA 0'],
};

/** Zones that cannot be entered from a new game: the Battle Tower's lift asks which challenge it is in, and no player gets to the other (a room of the Distortion World without a place in it). */
const NOT_ENTERED = ['BATTLE_TOWER_ELEVATOR', 'UNKNOWN_578'];

const SHOTS = 'test-artifacts/visible';
/** The parts the zones are shared out over, for the workers. */
const PARTS = 16;
/** Pixels of the 640×360 picture: fewer is not seen, and more must be there to see when it is drawn over everything. */
const SEEN = 20;
const TO_SEE = 60;

interface Place {
  zone: Id;
  x: number;
  y: number;
  z: number;
}

const short = (id: Id) => id.replace(/^\w+:(MAP_HEADER_)?/, '');

/**
 * Where a player stands in each zone: by one of its warps, else by an object, else on any tile. The 17 zones without a tile
 * have no land: map headers that the ROM has and no map uses.
 */
function places(reg: Registries): Place[] {
  const out: Place[] = [];
  for (const zone of reg.zones.values()) {
    if (NOT_ENTERED.includes(short(zone.id))) continue;
    const matrix = reg.matrices.get(zone.matrix)!;
    const offset = gridOffset(reg, zone.id);
    const grid = new MapGrid(reg, matrix, offset);
    const tiles = [...zone.events.warps, ...zone.events.objects].flatMap(({ x, z }) => [[x, z + 1], [x, z - 1], [x + 1, z], [x - 1, z]] as const);
    const own = matrix.chunks.flatMap((chunk, cell) => (chunk && (!matrix.zones || matrix.zones[cell] === zone.id) ? [cell] : []));
    for (const cell of own)
      for (let i = 0; i < 32 * 32; i++) tiles.push([offset.x + (cell % matrix.width) * 32 + (i % 32), offset.z + Math.floor(cell / matrix.width) * 32 + Math.floor(i / 32)]);
    const at = tiles.find(([x, z]) => !grid.blocked(x, z) && own.includes(grid.cell(x, z)!) && !/WARP|DOOR|STAIRS|ESCALATOR/.test(grid.behaviour(x, z)));
    if (at) out.push({ zone: zone.id, x: at[0], z: at[1], y: grid.heightAt(at[0] * 16 + 8, at[1] * 16 + 8, offset.y) });
  }
  return out;
}

/** In the page: what does not show in these zones, and how much was looked at. */
async function look({ places, SEEN, TO_SEE }: { places: Place[]; SEEN: number; TO_SEE: number }) {
  type Live<T> = Map<string | number, T>;
  interface Drawn {
    debug: { kept: boolean };
    effects: { live: Live<{ effect: { name: string }; object: THREE.Object3D } | null> };
    featureModels: { live: Live<{ root: THREE.Object3D | null }> };
    worldProps: { live: Live<{ root: THREE.Object3D | null }> };
    lift: { root: THREE.Object3D | null } | null;
    actors: { byKey: Live<{ object: THREE.Object3D }> };
    stats: { actors: { key: string; sprite: string; at: Vec3; visible: boolean; kind: string }[] };
  }
  interface Thing {
    name: string;
    at: Vec3;
    /** Read when it is looked at: a character is built when it is first drawn. */
    object: () => THREE.Object3D | null | undefined;
  }
  const store = (await new Function('return import("/__test/store.js")')()) as typeof import('../../packages/app/src/store.ts');
  const { importedSource } = (await new Function('return import("/__test/pack-source.js")')()) as typeof import('../../packages/app/src/pack-source.ts');
  const { mountFieldRenderer } = (await new Function('return import("/__test/renderer.js")')()) as typeof import('../../packages/render/src/renderer.ts');
  const db = await store.connect(store.openDb);
  const { assets } = await importedSource(db, (await db.use(store.listImports))[0]!.key);
  const { game } = window.openSinnohApp!;
  const start = { ...game.snapshot().state, objects: [], mapFeatures: null, follower: null };
  const canvas = document.createElement('canvas');
  const copy = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  copy.canvas.width = 640;
  copy.canvas.height = 360;

  const hidden: { name: string; at: string; seen: number; covers: number; picture: string }[] = [];
  /** Things without a picture even over everything. */
  const nothing: string[] = [];
  let count = 0;
  for (const { zone, ...at } of places) {
    game.load({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state: { ...start, player: { ...start.player, zone, ...at } } }, 'arrival');
    game.advance(24);
    let aim: Vec3 | null = null;
    const view = (): FieldView => {
      const v = game.world.view();
      // Neither a cave's darkness nor a route's fog hides what stands far from the player, nor does the player.
      return { ...v, actors: v.actors.filter((a) => a.localId !== 255), weather: 'platinum:OVERWORLD_WEATHER_CLEAR', darkness: null, ...(aim ? { camera: { ...v.camera, cur: aim, prev: aim } } : {}) };
    };
    const field = await mountFieldRenderer(canvas, { world: { view, fadeState: () => null }, registries: game.registries, state: game.state, assets, log: game.log });
    field.resize(copy.canvas.width, copy.canvas.height, 1);
    const drawn = field as unknown as Drawn;
    drawn.debug.kept = false;

    /** Draws until all that this view needs is in: `loading` is read right after a render. */
    const settle = async () => {
      const until = performance.now() + 60_000;
      for (;;) {
        field.render(1);
        if (!field.loading()) return;
        if (performance.now() > until) throw new Error(`${zone} did not finish loading`);
        await new Promise((r) => setTimeout(r));
      }
    };
    const frame = () => {
      field.render(1);
      copy.drawImage(canvas, 0, 0);
      return copy.getImageData(0, 0, copy.canvas.width, copy.canvas.height).data;
    };
    const differ = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let n = 0;
      for (let k = 0; k < a.length; k += 4) if (Math.abs(a[k]! - b[k]!) + Math.abs(a[k + 1]! - b[k + 1]!) + Math.abs(a[k + 2]! - b[k + 2]!) > 2) n++;
      return n;
    };
    const placed = (name: string, object: THREE.Object3D | null | undefined): Thing[] => (object ? [{ name, at: object.position.toArray(), object: () => object }] : []);
    const things = (): Thing[] => [
      // Not the grass and footprints of a step, which have the small keys.
      ...[...drawn.effects.live].flatMap(([key, e]) => (Number(key) < 1_000_000 ? [] : placed(`effect ${e?.effect.name} ${key}`, e?.object))),
      ...[...drawn.featureModels.live].flatMap(([key, e]) => placed(`feature ${key}`, e.root)),
      ...[...drawn.worldProps.live].flatMap(([key, e]) => placed(`prop ${key}`, e.root)),
      ...placed('lift', drawn.lift?.root),
      // By where the world has them: one off the screen is not placed.
      ...drawn.stats.actors.flatMap(({ key, sprite, at, visible, kind }) => (kind !== 'live' || !visible ? [] : [{ name: `actor ${sprite.replace(/^.*OBJ_EVENT_GFX_/, '')} ${key.split(':')[0]}`, at, object: () => drawn.actors.byKey.get(key)?.object }])),
    ];
    /** The picture without it: its layers and not `visible`, which the renderer sets. */
    const without = (object: THREE.Object3D) => {
      const masks: [THREE.Object3D, number][] = [];
      object.traverse((o) => masks.push([o, o.layers.mask]));
      for (const [o] of masks) o.layers.mask = 0;
      const picture = frame();
      for (const [o, mask] of masks) o.layers.mask = mask;
      return picture;
    };
    /** The picture with it over everything. Copies of its materials: another thing may share them. */
    const above = (object: THREE.Object3D) => {
      const was: [THREE.Mesh, THREE.Material | THREE.Material[], number][] = [];
      object.traverse((o) => 'material' in o && was.push([o as THREE.Mesh, (o as THREE.Mesh).material, o.renderOrder]));
      const free = (m: THREE.Material) => Object.assign(m.clone(), { depthTest: false, userData: m.userData, onBeforeCompile: m.onBeforeCompile, customProgramCacheKey: m.customProgramCacheKey });
      for (const [o, material] of was) {
        o.material = Array.isArray(material) ? material.map(free) : free(material);
        o.renderOrder = 1e6;
      }
      const picture = frame();
      for (const [o, material, order] of was) {
        for (const m of [o.material].flat()) m.dispose();
        Object.assign(o, { material, renderOrder: order });
      }
      return picture;
    };

    try {
      await settle();
      let left = things();
      while (left.length) {
        const [x, y, z] = (aim = left[0]!.at);
        await settle();
        const all = frame();
        // Those near it are looked at from here too.
        const near = left.filter(({ at: [ax, ay, az] }, i) => i === 0 || (Math.abs(ax - x) <= 96 && Math.abs(az - z) <= 56 && Math.abs(ay - y) <= 32));
        left = left.filter((t) => !near.includes(t));
        for (const { name, at, object: get } of near) {
          const object = get();
          // Its sprite has no picture (coverage reports those).
          if (!object) continue;
          count++;
          const none = without(object);
          const seen = differ(all, none);
          if (seen >= SEEN) continue;
          const covers = differ(above(object), none);
          const picture = canvas.toDataURL('image/jpeg');
          if (covers > TO_SEE) hidden.push({ name: `${zone.replace(/^\w+:MAP_HEADER_/, '')} ${name}`, at: at.map(Math.round).join(), seen, covers, picture });
          else nothing.push(`${zone.replace(/^\w+:MAP_HEADER_/, '')} ${name}`);
        }
      }
    } finally {
      field.dispose();
    }
  }
  db.close();
  return { count, hidden, nothing };
}

for (let part = 0; part < PARTS; part++) {
  test(`all that stands in the zones shows, part ${part + 1} of ${PARTS}`, async ({ page }) => {
    test.setTimeout(600_000);
    const mine = places(loadGamePacks([romSlice().pack]).registries).filter((_, i) => i % PARTS === part);
    await page.setViewportSize({ width: 640, height: 360 });
    await seedRomImport(page);
    await page.goto('/?replay');
    await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
    await page.evaluate(() => window.openSinnohGame!.reset(1));
    const { count, hidden, nothing } = await page.evaluate(look, { places: mine, SEEN, TO_SEE });
    console.log(`${mine.length} zones, ${count} things; no picture of their own: ${nothing.join(', ') || 'none'}`);
    // What to look at: the thing over everything (gitignored: ROM content, never commit).
    mkdirSync(SHOTS, { recursive: true });
    for (const { name, picture } of hidden) writeFileSync(`${SHOTS}/${name.replaceAll(' ', '-')}.jpg`, Buffer.from(picture.split(',')[1]!, 'base64'));
    const zones = new Set(mine.map((p) => short(p.zone)));
    const known = Object.values(HIDDEN).flat().filter((name: string) => zones.has(name.split(' ')[0]!));
    expect(hidden.filter((h) => !known.includes(h.name)).map(({ picture: _, ...h }) => h), 'hidden, and not on the DS').toEqual([]);
    expect(known.filter((name) => !hidden.some((h) => h.name === name)), 'in the list, but it shows').toEqual([]);
  });
}
