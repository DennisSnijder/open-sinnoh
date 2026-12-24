/**
 * Generates packs/demo, the OpenSinnoh demo: a short original adventure that plays with no ROM. Everything is made
 * here from code (maps, models, textures, people, creatures, music) or written by hand (the TypeScript scripts in
 * packs/demo/scripts, built to scripts.ir by `pnpm opensinnoh build packs/demo`).
 * Run: pnpm demo   (then `pnpm opensinnoh build packs/demo`)
 *
 * World: Mossbrook Village and Windmeadow Path on one matrix (a seamless walk north), the Glimmer Grove behind a gap
 * in the trees, the player's home and the inn. Story: tools/demo/story.ts; places: tools/demo/maps.ts.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GAME_RECORDS, SEALS } from '@opensinnoh/contracts';
import { battleTexts, fixtureAiScript } from '../fixtures/battle.ts';
import { battleCardArt } from '../fixtures/battle-card.ts';
import { fixtureChooseStarterImages, fixtureChooseStarterModels } from '../fixtures/choose-starter.ts';
import { DOOR_FRAMES, doorGltf } from '../fixtures/door.ts';
import { buildFixtureFont } from '../fixtures/font.ts';
import { writeGltf } from '../fixtures/gltf.ts';
import { fixtureBoxArt, fixtureCard, fixtureRibbonSheet, ribbonRecords } from '../fixtures/menus.ts';
import { encodePng } from '../fixtures/png.ts';
import { UI_TEXTS } from '../fixtures/ui-texts.ts';
import { backdrop, battleAtlas, CREATURES, effectAtlas, fieldAtlas, icon, itemIcon, personAtlas, platform, walkAnimations, type Person } from './art.ts';
import * as mon from './creatures.ts';
import { box, mesh, prism } from './geometry.ts';
import * as maps from './maps.ts';
import { demoSound } from './music.ts';
import { STORY_TEXTS, UI_OVERRIDES, battleWording } from './story.ts';
import { textures } from './textures.ts';
import { chunkParts, edge, tileWords, type ChunkSpec, type Parts } from './tiles.ts';

const OUT = join(import.meta.dirname, '../../packs/demo');
const id = (s: string) => `demo:${s}`;
type Id = `${string}:${string}`;
const tid = (s: string) => id(s) as Id;

// Generated folders are rewritten whole; scripts/, replays/ and the README are hand-written and kept.
for (const dir of ['models', 'textures', 'sprites', 'pokemon', 'ui2d', 'battle', 'sound', 'fonts', 'weather']) rmSync(join(OUT, dir), { recursive: true, force: true });
const write = (path: string, data: string | Uint8Array) => {
  mkdirSync(join(OUT, path, '..'), { recursive: true });
  writeFileSync(join(OUT, path), data);
};

// ---------- textures and map models ----------

const TEX = textures();
for (const [name, t] of Object.entries(TEX)) write(`textures/${name}.png`, t.png());
/** Materials that keep their own colour day and night: lit windows, glows and dark doorways. */
const UNLIT = new Set(['window', 'glow', 'black']);

function modelOf(name: string, parts: Parts, lit: boolean): string {
  const names = Object.keys(parts).filter((m) => parts[m]!.positions.length);
  for (const m of names) if (!TEX[m]) throw new Error(`demo: no texture ${m}`);
  return writeGltf(
    name,
    names.map((m) => ({ name: m, texture: `../textures/${m}.png`, lantern: lit && !UNLIT.has(m) ? { lit: true, lights: 3 } : {} })),
    names.map((m, i) => {
      const { positions, uvs, normals } = parts[m]!;
      // A lit material's vertex colours are the area light's (the renderer relights them): white to start.
      return lit && !UNLIT.has(m) ? { material: i, positions, uvs, normals, colors: positions.flatMap((_, k) => (k % 3 ? [] : [1, 1, 1, 1])) } : { material: i, positions, uvs };
    }),
  );
}

const CHUNKS: Record<string, ChunkSpec> = { VILLAGE: maps.village(), ROUTE: maps.route(), GROVE: maps.grove(), HOME: maps.home(), INN: maps.inn() };
for (const [name, spec] of Object.entries(CHUNKS)) write(`models/${name.toLowerCase()}.gltf`, modelOf(name.toLowerCase(), chunkParts(spec), !spec.interior));
write('models/door.gltf', doorGltf());

/** The lantern's light, an object shown once it is lit: warm glass and a flame, unlit so it glows at night. */
{
  const p: Parts = { glow: mesh() };
  box(p.glow!, [-7.3, 47, -7.3], [7.3, 63, 7.3], ['px', 'nx', 'pz', 'nz']);
  write('models/lantern-light.gltf', modelOf('lantern-light', p, false));
}

/** The title: the old lantern, lit, on a grassy knoll with pines and flowers, and Wickwing's glow beside it. */
{
  const p: Parts = {};
  const part = (n: string) => (p[n] ??= mesh());
  prism(part('grass'), 0, 0, -30, 0, 140, 118, 12, 0.2);
  prism(part('path'), 0, 0, 0, 0.5, 24, 24, 10, 0);
  prism(part('stone'), 0, 0, 0, 6, 9, 8, 8, 0.39);
  box(part('iron'), [-2, 6, -2], [2, 46, 2]);
  box(part('iron'), [-9, 44, -9], [9, 47, 9]);
  box(part('glow'), [-7, 47, -7], [7, 63, 7], ['px', 'nx', 'pz', 'nz']);
  prism(part('iron'), 0, 0, 63, 74, 12, 0, 4, Math.PI / 4);
  for (const [x, z, s] of [[-70, -40, 1.2], [-95, 10, 1], [80, -30, 1.3], [60, -75, 0.9], [-40, -85, 1.1]] as [number, number, number][]) {
    prism(part('bark'), x, z, 0, 8 * s, 2.5 * s, 2 * s, 5, x, false);
    prism(part('pine'), x, z, 6 * s, 28 * s, 13 * s, 0, 7, x);
    prism(part('pine'), x, z, 18 * s, 40 * s, 10 * s, 0, 7, x + 0.4);
    prism(part('pine'), x, z, 30 * s, 52 * s, 7 * s, 0, 7, x + 0.8);
  }
  for (const [x, z] of [[30, 20], [-34, 26], [44, -10], [-20, 44], [12, 52]]) prism(part('cap'), x!, z!, 0, 3, 3, 0, 6, x!);
  // a moth of light circling the lamp
  for (const k of [-1, 1]) prism(part('glow'), 22 + k * 5, 18, 50, 51, 5, 4, 6, k);
  write('models/title.gltf', modelOf('title', p, false));
}

const starterScene = fixtureChooseStarterModels();
for (const [file, gltf] of Object.entries(starterScene.models)) write(`models/${file}`, gltf);
for (const [file, png] of Object.entries(starterScene.textures)) write(`textures/${file}`, png);
for (const [path, png] of Object.entries(fixtureChooseStarterImages())) write(path, png);

// ---------- people ----------

const SKIN: [number, number, number] = [250, 214, 180];
const PEOPLE: Record<string, [number, Person]> = {
  HERO: [1, { skin: SKIN, hair: [70, 50, 40], style: 'cap', hat: [222, 72, 60], shirt: [60, 110, 200], pants: [56, 60, 84] }],
  HEROINE: [2, { skin: SKIN, hair: [120, 70, 44], style: 'long', shirt: [236, 120, 150], pants: [60, 70, 110] }],
  MUM: [3, { skin: SKIN, hair: [150, 90, 60], style: 'bun', shirt: [120, 170, 110], pants: [90, 70, 60], coat: [240, 230, 200] }],
  WARDEN: [4, { skin: [236, 196, 160], hair: [200, 200, 210], style: 'bun', shirt: [70, 110, 90], pants: [60, 70, 60], coat: [86, 132, 100] }],
  FRIEND: [5, { skin: SKIN, hair: [240, 196, 90], style: 'short', shirt: [250, 170, 60], pants: [70, 80, 120] }],
  OLD_MAN: [6, { skin: [236, 200, 170], hair: [220, 220, 220], style: 'bald', shirt: [150, 120, 90], pants: [90, 80, 70], coat: [130, 100, 74] }],
  KID: [7, { skin: SKIN, hair: [60, 40, 30], style: 'short', shirt: [230, 80, 90], pants: [60, 120, 190] }],
  WOMAN: [8, { skin: [226, 180, 140], hair: [40, 30, 30], style: 'long', shirt: [160, 110, 200], pants: [80, 60, 90] }],
  SCOUT: [9, { skin: SKIN, hair: [100, 70, 40], style: 'cap', hat: [90, 130, 70], shirt: [150, 160, 90], pants: [110, 100, 70] }],
  HIKER: [10, { skin: [220, 170, 130], hair: [90, 60, 40], style: 'hood', hat: [180, 90, 60], shirt: [200, 120, 70], pants: [90, 80, 70] }],
  INNKEEPER: [11, { skin: SKIN, hair: [170, 100, 60], style: 'short', shirt: [240, 240, 230], pants: [80, 70, 70], coat: [96, 140, 200] }],
  CLERK: [12, { skin: [210, 160, 120], hair: [30, 30, 40], style: 'bun', shirt: [200, 80, 70], pants: [70, 60, 60], coat: [240, 220, 160] }],
  STARGAZER: [13, { skin: SKIN, hair: [90, 90, 130], style: 'hood', hat: [60, 70, 130], shirt: [80, 90, 150], pants: [50, 50, 80] }],
  TRAVELER: [14, { skin: [240, 200, 170], hair: [200, 120, 60], style: 'cap', hat: [70, 150, 150], shirt: [210, 200, 150], pants: [100, 90, 70] }],
  GIRL: [15, { skin: SKIN, hair: [230, 150, 70], style: 'long', shirt: [250, 230, 120], pants: [110, 170, 110] }],
};
const sprites: Record<string, unknown>[] = [];
for (const [name, [sourceIndex, person]] of Object.entries(PEOPLE)) {
  const file = `sprites/${name.toLowerCase().replace(/_/g, '-')}.png`;
  write(file, personAtlas(person));
  sprites.push({ id: id(`SPRITE_${name}`), sourceIndex, atlas: id(file), frameSize: 32, frameCount: 16, animations: walkAnimations() });
}
// Field effects: tall grass rustling, footprints, a splash (one atlas of 4 frames).
write('sprites/effects.png', effectAtlas());
const one = (frame: number) => [{ frame, ticks: 1 }];
sprites.push({
  id: id('SPRITE_EFFECTS'),
  sourceIndex: 0x1000,
  atlas: id('sprites/effects.png'),
  frameSize: 32,
  frameCount: 4,
  animations: {
    ...Object.fromEntries(['down', 'up', 'left', 'right'].flatMap((d) => [`stand-${d}`, `walk-${d}`]).map((k) => [k, one(0)])),
    footprints: one(2),
    splash: one(3),
    ripple: one(3),
    rustle: [{ frame: 0, ticks: 6 }, { frame: 1, ticks: 6 }, { frame: 0, ticks: 1 }],
  },
});
// An item on the ground: a capture orb as a static billboard.
write('sprites/orb.png', itemIcon([208, 72, 64], true));
sprites.push({ id: id('SPRITE_ITEM_ORB'), sourceIndex: 0x57, atlas: id('sprites/orb.png'), frameSize: 32, frameCount: 1, animations: Object.fromEntries(['down', 'up', 'left', 'right'].flatMap((d) => [[`stand-${d}`, one(0)], [`walk-${d}`, one(0)]])) });
sprites.push({ id: id('SPRITE_LANTERN_LIGHT'), sourceIndex: 0x58, model: id('MODEL_LANTERN_LIGHT') });

// ---------- creatures: battle pictures, icons, field sets, cries ----------

const pokemonSprites: unknown[] = [];
const followers: unknown[] = [];
const anim = { frames: [{ frame: 0, ticks: 8, dx: 0, dy: 0 }, { frame: 1, ticks: 8, dx: 0, dy: 0 }, { frame: 0, ticks: 8, dx: 0, dy: 0 }], animation: 0, startDelay: 0, cryDelay: 0 };
for (const [name, draw] of Object.entries(CREATURES)) {
  const sp = mon.species.find((s) => s.id === id(`SPECIES_${name.toUpperCase()}`))!;
  write(`pokemon/${name}.png`, battleAtlas(draw));
  write(`pokemon/${name}-shiny.png`, battleAtlas(draw, ([r, g, b]) => [b, r, g]));
  write(`pokemon/${name}-icon.png`, icon(draw));
  write(`sprites/${name}.png`, fieldAtlas(draw, name === 'wickwing' ? 30 : 24));
  pokemonSprites.push({
    id: sp.id,
    sourceIndex: sp.sourceIndex,
    forms: [{ atlas: id(`pokemon/${name}.png`), shinyAtlas: id(`pokemon/${name}-shiny.png`), front: { y: 0, yOffset: 0 }, back: { y: 80, yOffset: 0 }, icon: id(`pokemon/${name}-icon.png`) }],
    front: anim,
    back: anim,
    yOffset: 0,
    shadow: { x: 0, size: 1 },
  });
  sprites.push({ id: id(`SPRITE_${name.toUpperCase()}`), sourceIndex: 0x200 + sp.sourceIndex, atlas: id(`sprites/${name}.png`), frameSize: 32, frameCount: 16, animations: walkAnimations() });
  followers.push({ id: id(`FOLLOWER_${name.toUpperCase()}`), species: sp.id, form: 0, sprite: id(`SPRITE_${name.toUpperCase()}`), size: 'small', animation: 'walk' });
}
for (const { path, colour, orb } of mon.itemIcons) write(path, itemIcon(colour, orb));

// ---------- battle scenes ----------

const times = ['day', 'twilight', 'night'] as const;
const battleBackgrounds = (['PLAIN', 'FOREST'] as const).map((name) => {
  for (const t of times) write(`battle/bg-${name.toLowerCase()}-${t}.png`, backdrop(t, name === 'FOREST'));
  return { id: id(`BACKGROUND_${name}`), ...Object.fromEntries(times.map((t) => [t, id(`battle/bg-${name.toLowerCase()}-${t}.png`)])) };
});
const ui2d: unknown[] = [];
const battleTerrains = (['PLAIN', 'GRASS'] as const).map((name) => {
  const sheets = Object.fromEntries(
    times.map((t) => {
      const file = `battle/platform-${name.toLowerCase()}-${t}.png`;
      write(file, platform(t, name === 'GRASS' ? 'grass' : 'path'));
      ui2d.push({ id: id(`ui2d/battle/platform_${name.toLowerCase()}_${t}`), atlas: id(file), cells: [{ x: 0, y: 0, w: 128, h: 32, ox: 64, oy: 16 }] });
      return [t, id(`ui2d/battle/platform_${name.toLowerCase()}_${t}`)];
    }),
  );
  return { id: id(`TERRAIN_${name}`), player: { ...sheets, x: 64, y: 136, start: [336, 136] }, enemy: { ...sheets, x: 192, y: 88, start: [-80, 88] } };
});

// ---------- menus' art (the fixture's helpers, in this pack's namespace) ----------

const cardArt = battleCardArt(mon.types.map((t) => t.name.toLowerCase()));
for (const [path, png] of Object.entries(cardArt.files)) write(path, png);
const card = fixtureCard();
write('ui2d/trainer_case/card.png', card.png);
const boxArt = fixtureBoxArt((s) => id(s));
for (const [path, png] of Object.entries(boxArt.files)) write(path, png);
const ribbonSheet = fixtureRibbonSheet();
write('ui2d/summary/ribbons.png', encodePng(ribbonSheet.width, ribbonSheet.height, ribbonSheet.rgba));
{
  const rgba = new Uint8Array(8 * 8 * 4);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (Math.abs(x - 3.5) + Math.abs(y - 3.5) <= 4) rgba.set([255, 255, 255, 255], (y * 8 + x) * 4);
  write('ui2d/evolution/particles.png', encodePng(8, 8, rgba));
}
const { png: fontPng, ...fontMetrics } = buildFixtureFont();
write('fonts/message.png', fontPng);

const sound = demoSound();
for (const [path, bytes] of Object.entries(sound.files)) write(path, bytes);

// ---------- texts ----------

const battle = battleTexts(tid, mon.moves);
const texts = [
  ...Object.entries({ ...UI_TEXTS, ...UI_OVERRIDES }).map(([name, text]) => ({ id: id(name), text })),
  ...battle.texts.map(battleWording),
  ...mon.creatureTexts,
  ...mon.boxNameTexts,
  ...Object.entries(STORY_TEXTS).map(([name, text]) => ({ id: id(name), text })),
];

// ---------- lights: day, evening and night on the real clock ----------

type V3 = [number, number, number];
const lightSet = (key: V3, fill: V3, ambient: V3, emission: V3) => ({
  lights: [{ color: key, direction: [0.45, -0.8, -0.4] as V3 }, { color: fill, direction: [-0.5, 0.6, 0.6] as V3 }, null, null],
  diffuse: [0.62, 0.62, 0.62] as V3,
  ambient,
  specular: [0.08, 0.08, 0.08] as V3,
  emission,
});
const DAY = lightSet([1, 0.97, 0.88], [0.4, 0.46, 0.6], [0.32, 0.33, 0.34], [0.24, 0.24, 0.24]);
const DAWN = lightSet([1, 0.82, 0.74], [0.42, 0.42, 0.62], [0.3, 0.28, 0.32], [0.2, 0.18, 0.2]);
const EVENING = lightSet([1, 0.7, 0.42], [0.46, 0.36, 0.52], [0.3, 0.26, 0.26], [0.18, 0.14, 0.14]);
const NIGHT = lightSet([0.36, 0.42, 0.7], [0.18, 0.2, 0.38], [0.26, 0.28, 0.36], [0.08, 0.09, 0.15]);
const schedule = (day: typeof DAY, dawn: typeof DAY, evening: typeof DAY, night: typeof DAY) => [
  { until: 5 * 3600, ...night },
  { until: 7 * 3600, ...dawn },
  { until: 17 * 3600, ...day },
  { until: 20 * 3600, ...evening },
  { until: 24 * 3600, ...night },
];
const dim = (s: typeof DAY, k: number) => ({ ...s, lights: s.lights.map((l) => (l ? { ...l, color: l.color.map((c) => c * k) as V3 } : null)) });

// ---------- tile behaviours ----------

const BEHAVIOURS: Record<string, number> = { NONE: 0x00, TALL_GRASS: 0x02, JUMP_SOUTH: 0x3b, DOOR: 0x69, PC: 0x83, BOOKSHELF_1: 0xe1 };
const INTERACT: Record<string, { label: string; facing: string }> = { PC: { label: id('Common_PC'), facing: 'up' }, BOOKSHELF_1: { label: id('Common_Bookshelf'), facing: 'any' } };

// ---------- places ----------

const V = 32; // the village's rows on the matrix, below the path
const obj = (localId: number, sprite: string, x: number, z: number, facing: string, label: string, o: { movementType?: number; range?: number; hideFlag?: string; trainer?: string; sight?: number } = {}) => ({
  localId,
  sprite: id(sprite),
  movementType: o.movementType ?? (facing === 'up' ? 14 : facing === 'down' ? 15 : facing === 'left' ? 16 : 17),
  trainerType: o.trainer ? 1 : 0,
  ...(o.trainer ? { trainer: { id: id(o.trainer), battler: 0 } } : {}),
  ...(o.hideFlag ? { hideFlag: id(o.hideFlag) } : {}),
  label: id(label),
  facing,
  data: [o.sight ?? 0, 0, 0],
  range: { x: o.range ?? 0, z: o.range ?? 0 },
  x,
  z,
  y: 0,
});
const bg = (label: string, x: number, z: number, facing = 'up') => ({ label: id(label), kind: 'interact', x, z, y: 0, facing });
const zone = (name: string, display: string, o: Record<string, unknown>) => ({ id: id(name), name: display, weather: id('OVERWORLD_WEATHER_CLEAR'), mapScripts: { onFrame: [] }, ...o });

const zones = [
  zone('HOME', 'Home', {
    matrix: id('MATRIX_HOME'),
    area: id('AREA_INDOOR'),
    camera: id('CAM_INTERIOR'),
    mapType: 'indoors',
    music: { day: id('SEQ_VILLAGE'), night: id('SEQ_VILLAGE_NIGHT') },
    altMusic: { flag: id('FLAG_LANTERN_LIT'), music: id('SEQ_FESTIVAL') },
    flags: { bike: false, running: false, escapeRope: false, fly: false },
    follow: 'prevent',
    blackOut: { spawn: 1, x: maps.ROOM_EXIT.x, z: maps.ROOM_EXIT.z - 1, label: id('Home_BlackOutRecover') },
    mapScripts: { onFrame: [{ var: id('VAR_STORY'), value: 0, label: id('Home_Wake') }] },
    events: { bgs: [], objects: [obj(0, 'SPRITE_MUM', 12, 15, 'right', 'Home_Mum')], warps: [{ x: maps.ROOM_EXIT.x, z: maps.ROOM_EXIT.z + 1, toZone: id('VILLAGE'), toWarp: 0 }], coords: [] },
  }),
  zone('INN', 'Sleepy Moth Inn', {
    matrix: id('MATRIX_INN'),
    area: id('AREA_INDOOR'),
    camera: id('CAM_INTERIOR'),
    mapType: 'indoors',
    music: { day: id('SEQ_VILLAGE'), night: id('SEQ_VILLAGE_NIGHT') },
    altMusic: { flag: id('FLAG_LANTERN_LIT'), music: id('SEQ_FESTIVAL') },
    flags: { bike: false, running: false, escapeRope: false, fly: false },
    follow: 'prevent',
    events: {
      bgs: [],
      objects: [obj(0, 'SPRITE_INNKEEPER', 13, 13, 'down', 'Inn_Keeper'), obj(1, 'SPRITE_CLERK', 18, 13, 'down', 'Inn_Clerk'), obj(2, 'SPRITE_TRAVELER', 19, 16, 'down', 'Inn_Traveler', { movementType: 3, range: 1 })],
      warps: [{ x: maps.ROOM_EXIT.x, z: maps.ROOM_EXIT.z + 1, toZone: id('VILLAGE'), toWarp: 1 }],
      coords: [],
    },
  }),
  zone('VILLAGE', 'Mossbrook Village', {
    matrix: id('MATRIX_MAIN'),
    area: id('AREA_OUTDOOR'),
    camera: id('CAM_OUTDOOR'),
    mapType: 'town',
    music: { day: id('SEQ_VILLAGE'), night: id('SEQ_VILLAGE_NIGHT') },
    altMusic: { flag: id('FLAG_LANTERN_LIT'), music: id('SEQ_FESTIVAL') },
    flags: { bike: false, running: true, escapeRope: false, fly: false },
    battleBackground: id('BACKGROUND_PLAIN'),
    mapScripts: { onTransition: id('Village_OnTransition'), onFrame: [] },
    events: {
      bgs: [
        bg('Village_Sign', 13, V + 3),
        bg('Village_CottageSign', 18, V + 25),
        bg('Village_CottageDoor', maps.COTTAGE.door, V + maps.COTTAGE.z + maps.COTTAGE.d),
        bg('Village_Lantern', maps.LANTERN.x, V + maps.LANTERN.z, 'any'),
      ],
      objects: [
        obj(0, 'SPRITE_WARDEN', 14, V + 16, 'down', 'Village_Warden'),
        obj(1, 'SPRITE_FRIEND', 17, V + 16, 'left', 'Village_Friend', { hideFlag: 'FLAG_HIDE_FRIEND' }),
        obj(2, 'SPRITE_OLD_MAN', 12, V + 22, 'left', 'Village_Bram'),
        obj(3, 'SPRITE_KID', 18, V + 13, 'down', 'Village_Lina', { movementType: 3, range: 2 }),
        obj(4, 'SPRITE_WOMAN', 27, V + 12, 'left', 'Village_Hedda', { movementType: 2 }),
        obj(5, 'SPRITE_LANTERN_LIGHT', maps.LANTERN.x, V + maps.LANTERN.z, 'down', 'Village_Lantern', { movementType: 0, hideFlag: 'FLAG_HIDE_LANTERN_LIGHT' }),
        obj(6, 'SPRITE_STARGAZER', 19, V + 8, 'up', 'Village_Stargazer', { hideFlag: 'FLAG_HIDE_STARGAZER' }),
      ],
      warps: [
        { x: maps.HOME.door, z: V + maps.HOME.z + maps.HOME.d, toZone: id('HOME'), toWarp: 0 },
        { x: maps.INN.door, z: V + maps.INN.z + maps.INN.d, toZone: id('INN'), toWarp: 0 },
      ],
      coords: [
        ...[0, 1].map((value) => ({ label: id('Village_Gate'), x: 14, z: V + 1, width: 3, length: 1, y: 0, var: id('VAR_STORY'), value })),
        { label: id('Village_WardenCalls'), x: 11, z: V + 12, width: 10, length: 1, y: 0, var: id('VAR_STORY'), value: 1 },
        { label: id('Village_WardenCalls'), x: 11, z: V + 12, width: 10, length: 1, y: 0, var: id('VAR_STORY'), value: 3 },
      ],
    },
  }),
  zone('ROUTE', 'Windmeadow Path', {
    matrix: id('MATRIX_MAIN'),
    area: id('AREA_OUTDOOR'),
    camera: id('CAM_OUTDOOR'),
    mapType: 'route',
    music: { day: id('SEQ_ROUTE'), night: id('SEQ_ROUTE') },
    flags: { bike: false, running: true, escapeRope: false, fly: false },
    encounters: id('ENC_ROUTE'),
    battleBackground: id('BACKGROUND_PLAIN'),
    events: {
      bgs: [bg('Route_Sign', 17, 28), bg('Route_GroveSign', 17, 3)],
      objects: [
        obj(0, 'SPRITE_SCOUT', maps.SCOUT.x, maps.SCOUT.z, 'down', 'Route_Scout', { trainer: 'TRAINER_SCOUT', sight: 3 }),
        obj(1, 'SPRITE_GIRL', 22, 25, 'down', 'Route_Pia', { movementType: 3, range: 1 }),
        obj(2, 'SPRITE_HIKER', 5, 26, 'left', 'Route_Gus'),
        obj(3, 'SPRITE_ITEM_ORB', 27, 12, 'down', 'Route_Item', { movementType: 0, hideFlag: 'FLAG_ROUTE_ITEM' }),
      ],
      warps: [{ x: maps.GROVE_GAP.x, z: maps.GROVE_GAP.z, toZone: id('GROVE'), toWarp: 0 }],
      coords: [],
    },
  }),
  zone('GROVE', 'Glimmer Grove', {
    matrix: id('MATRIX_GROVE'),
    area: id('AREA_GROVE'),
    camera: id('CAM_OUTDOOR'),
    mapType: 'outdoors',
    music: { day: id('SEQ_GROVE'), night: id('SEQ_GROVE') },
    flags: { bike: false, running: true, escapeRope: false, fly: false },
    encounters: id('ENC_GROVE'),
    battleBackground: id('BACKGROUND_FOREST'),
    // Stepping into the clearing, the camera comes down closer and lower, onto the shrine.
    cameraRegions: [{ x: 10, z: 5, width: 13, height: 9, camera: id('CAM_SHRINE'), blend: 36 }],
    events: {
      bgs: [bg('Grove_Tablet', 14, 13), bg('Grove_Shrine', maps.SHRINE.x, maps.SHRINE.z)],
      objects: [obj(0, 'SPRITE_WICKWING', maps.GUARDIAN.x, maps.GUARDIAN.z, 'down', 'Grove_Wickwing', { movementType: 0, hideFlag: 'FLAG_HIDE_WICKWING' })],
      warps: [{ x: 16, z: 31, toZone: id('ROUTE'), toWarp: 0 }],
      coords: [{ label: id('Grove_Wickwing'), x: 12, z: 13, width: 6, length: 1, y: 0, var: id('VAR_STORY'), value: 2 }],
    },
  }),
];

// ---------- the data ----------

const data = {
  ...sound.records,
  cameras: [
    { id: id('CAM_OUTDOOR'), distance: 667, angle: [-56, 0, 0], projection: 'perspective', fovY: 16.2, near: 150, far: 1200 },
    { id: id('CAM_SHRINE'), distance: 520, angle: [-38, 0, 0], projection: 'perspective', fovY: 16.2, near: 150, far: 1200 },
    { id: id('CAM_INTERIOR'), distance: 1564, angle: [-50, 0, 0], projection: 'orthographic', fovY: 7, near: 150, far: 1735 },
  ],
  models: [
    ...Object.keys(CHUNKS).map((n) => ({ id: id(`MODEL_${n}`), gltf: id(`models/${n.toLowerCase()}.gltf`) })),
    { id: id('MODEL_DOOR'), gltf: id('models/door.gltf') },
    { id: id('MODEL_LANTERN_LIGHT'), gltf: id('models/lantern-light.gltf') },
    { id: id('MODEL_TITLE'), gltf: id('models/title.gltf') },
    ...Object.keys(starterScene.models).map((file) => ({ id: id(`MODEL_CHOOSE_STARTER_${file.slice('choose-starter-'.length, -'.gltf'.length).replace(/-/g, '_').toUpperCase()}`), gltf: id(`models/${file}`) })),
  ],
  props: [{ id: id('PROP_DOOR'), model: id('MODEL_DOOR'), animations: { open: { clip: 'open', ticks: DOOR_FRAMES }, close: { clip: 'close', ticks: DOOR_FRAMES } } }],
  areas: [
    { id: id('AREA_INDOOR'), light: id('LIGHT_LAMP') },
    { id: id('AREA_OUTDOOR'), light: id('LIGHT_OUTDOOR') },
    { id: id('AREA_GROVE'), light: id('LIGHT_GROVE') },
  ],
  lights: [
    { id: id('LIGHT_OUTDOOR'), ...DAY, schedule: schedule(DAY, DAWN, EVENING, NIGHT) },
    // The grove is shadier, and darker still at night.
    { id: id('LIGHT_GROVE'), ...dim(DAY, 0.86), schedule: schedule(dim(DAY, 0.86), dim(DAWN, 0.85), dim(EVENING, 0.85), dim(NIGHT, 0.8)) },
    { id: id('LIGHT_LAMP'), indoor: true, lights: [{ color: [1, 0.85, 0.6], direction: [0, -0.8, -0.6] }, null, null, null], diffuse: [0.55, 0.5, 0.45], ambient: [0.4, 0.38, 0.35], specular: [0, 0, 0], emission: [0.3, 0.28, 0.25] },
  ],
  textureAnimations: [{ id: id('ANIM_WATER'), kind: 'scroll', material: 'water', frames: 240, translateS: Array.from({ length: 240 }, (_, i) => i / 240), translateT: 0 }],
  encounters: mon.encounters,
  tileBehaviors: Object.entries(BEHAVIOURS).map(([name, sourceIndex]) => ({ id: id(`TILE_BEHAVIOR_${name}`), sourceIndex, name, ...(INTERACT[name] ? { interact: INTERACT[name] } : {}) })),
  fieldEffects: [
    { id: id('FLDEFF_TRACKS'), sourceIndex: 0x0b, name: '0B', sprite: id('SPRITE_EFFECTS') },
    { id: id('FLDEFF_SPLASH'), sourceIndex: 0x11, name: '11', sprite: id('SPRITE_EFFECTS'), animations: { splash: { clip: 'splash', ticks: 12 } } },
    { id: id('FLDEFF_RIPPLE'), sourceIndex: 0x15, name: '15', sprite: id('SPRITE_EFFECTS') },
    { id: id('FLDEFF_TALL_GRASS'), sourceIndex: 0x13, name: 'TALL_GRASS', sprite: id('SPRITE_EFFECTS'), animations: { rustle: { clip: 'rustle', ticks: 13 } } },
  ],
  weathers: [{ id: id('OVERWORLD_WEATHER_CLEAR'), sourceIndex: 0, name: 'CLEAR' }],
  chunks: Object.entries(CHUNKS).map(([n, spec]) => ({
    id: id(`CHUNK_${n}`),
    tiles: tileWords(spec.canvas),
    model: id(`MODEL_${n}`),
    props: (spec.buildings ?? []).filter((b) => b !== maps.COTTAGE).map((b) => ({ prop: id('PROP_DOOR'), position: [edge(b.door), 0, edge(b.z + b.d) + 1], rotation: [0, 0, 0], scale: [1, 1, 1] })),
    terrain: { points: [[-256, -256], [256, 256]], normals: [[0, 1, 0]], constants: [0], plates: [{ p1: 0, p2: 1, normal: 0, constant: 0 }], strips: [{ z: -256, count: 1, start: 0 }], accessList: [0] },
  })),
  matrices: [
    { id: id('MATRIX_MAIN'), width: 1, height: 2, chunks: [id('CHUNK_ROUTE'), id('CHUNK_VILLAGE')], zones: [id('ROUTE'), id('VILLAGE')] },
    { id: id('MATRIX_GROVE'), width: 1, height: 1, chunks: [id('CHUNK_GROVE')] },
    { id: id('MATRIX_HOME'), width: 1, height: 1, chunks: [id('CHUNK_HOME')] },
    { id: id('MATRIX_INN'), width: 1, height: 1, chunks: [id('CHUNK_INN')] },
  ],
  sprites,
  followers,
  movements: [
    { id: id('MV_EXCLAIM'), steps: [{ op: 'emote_exclamation_mark', count: 1 }] },
    { id: id('MV_PLAYER_BACK'), steps: [{ op: 'walk_normal_south', count: 1 }] },
    { id: id('MV_FACE_UP'), steps: [{ op: 'face_north', count: 1 }] },
    { id: id('MV_FACE_DOWN'), steps: [{ op: 'face_south', count: 1 }] },
    { id: id('MV_FACE_LEFT'), steps: [{ op: 'face_west', count: 1 }] },
    { id: id('MV_FACE_RIGHT'), steps: [{ op: 'face_east', count: 1 }] },
    { id: id('MV_FRIEND_LEAVE'), steps: [{ op: 'walk_fast_east', count: 2 }, { op: 'walk_fast_north', count: 6 }] },
    { id: id('MV_FRIEND_ARRIVE'), steps: [{ op: 'walk_fast_south', count: 3 }, { op: 'face_west', count: 1 }] },
    { id: id('MV_GUARDIAN_HOP'), steps: [{ op: 'emote_exclamation_mark', count: 1 }, { op: 'walk_slow_south', count: 1 }] },
    { id: id('MV_GUARDIAN_LEAVE'), steps: [{ op: 'walk_fast_north', count: 3 }] },
  ],
  flags: [
    { id: id('FLAG_HIDE_FRIEND'), initial: false, scope: 'saved' },
    { id: id('FLAG_HIDE_LANTERN_LIGHT'), initial: true, scope: 'saved' },
    { id: id('FLAG_LANTERN_LIT'), initial: false, scope: 'saved' },
    { id: id('FLAG_HIDE_WICKWING'), initial: false, scope: 'saved' },
    { id: id('FLAG_ROUTE_ITEM'), initial: false, scope: 'saved' },
    { id: id('FLAG_HIDE_STARGAZER'), initial: true, scope: 'saved' },
    // Trainer flags: trainer sourceIndex + 0x550 (decomp TRAINER_DEFEATED_FLAGS_START).
    { id: id('FLAG_TRAINER_SCOUT'), sourceIndex: 0x551, initial: false, scope: 'saved' },
    // The trainer card's star (decomp FLAG_GAME_COMPLETED), set when the lantern is lit.
    { id: id('FLAG_GAME_COMPLETED'), sourceIndex: 2404, initial: false, scope: 'saved' },
    // System flags the field reads by number (decomp FLAG_STRENGTH_ACTIVE, Flash, Defog, the cycling road, the
    // contest master stars, the Eterna arrival behind Rowan's rating), as the fixture carries them.
    { id: id('FLAG_MAP_LOCAL_0'), sourceIndex: 1, initial: false, scope: 'map' },
    { id: id('FLAG_STRENGTH_ACTIVE'), sourceIndex: 2402, initial: false, scope: 'saved' },
    { id: id('FLAG_FLASH_ACTIVE'), sourceIndex: 2426, initial: false, scope: 'saved' },
    { id: id('FLAG_DEFOG_ACTIVE'), sourceIndex: 2427, initial: false, scope: 'saved' },
    ...['COOL', 'BEAUTY', 'CUTE', 'SMART', 'TOUGH'].map((c, i) => ({ id: id(`FLAG_CONTEST_MASTER_${c}`), sourceIndex: 2408 + i, initial: false, scope: 'saved' as const })),
    { id: id('FLAG_ON_CYCLING_ROAD'), sourceIndex: 2452, initial: false, scope: 'saved' },
    { id: id('FLAG_FORCE_BIKING_IN_GATE'), sourceIndex: 2454, initial: false, scope: 'saved' },
    { id: id('FLAG_FIRST_ARRIVAL_ETERNA_CITY'), sourceIndex: 2490, initial: false, scope: 'saved' },
  ],
  vars: [
    // The story, one saved var: 0 asleep, 1 awake, 2 a companion chosen, 3 the guardian's spark, 4 the lantern lit.
    { id: id('VAR_STORY'), initial: 0, scope: 'saved' },
    { id: id('VAR_PLAYER_STARTER'), sourceIndex: 0x4030, initial: 0, scope: 'saved' },
    { id: id('VAR_MAP_LOCAL_0'), sourceIndex: 0x4000, initial: 0, scope: 'map' },
    { id: id('VAR_OBJ_GFX_ID_0'), sourceIndex: 0x4020, initial: 0, scope: 'saved' },
    { id: id('VAR_RESULT'), sourceIndex: 0x800c, initial: 0, scope: 'temp' },
    { id: id('VAR_MSG_PRE'), sourceIndex: 0x8000, initial: 0, scope: 'temp' },
    { id: id('VAR_MSG_POST'), sourceIndex: 0x8001, initial: 0, scope: 'temp' },
    { id: id('VAR_MSG_FEW'), sourceIndex: 0x8002, initial: 0, scope: 'temp' },
    { id: id('VAR_0x8004'), sourceIndex: 0x8004, initial: 0, scope: 'temp' },
    { id: id('VAR_0x8005'), sourceIndex: 0x8005, initial: 0, scope: 'temp' },
    { id: id('VAR_0x8006'), sourceIndex: 0x8006, initial: 0, scope: 'temp' },
  ],
  texts,
  textBanks: [
    {
      // The starter scene's bank (pl_msg 360 on Platinum): the VM titles the choice panel with entry 7.
      id: id('TEXT_BANK_CHOOSE_STARTER'),
      sourceIndex: 360,
      messages: ['Text_StarterIntro', 'Text_StarterAsk0', 'Text_StarterAsk1', 'Text_StarterAsk2', 'Text_StarterBlank', 'Text_StarterBlank', 'Text_StarterBlank', 'Text_StarterPick'].map(id),
    },
    ...battle.textBanks,
  ],
  species: mon.species,
  moves: mon.moves,
  abilities: mon.abilities,
  types: mon.types,
  natures: mon.natures,
  growthRates: mon.growthRates,
  items: mon.items,
  marts: mon.marts,
  staticEncounters: [
    {
      id: id('STATIC_WICKWING'),
      species: id('SPECIES_WICKWING'),
      level: 7,
      moves: ['WING_FLUTTER', 'GLOW_DUST', 'HUM', 'LANTERN_BLAZE'].map((m) => id(`MOVE_${m}`)),
      heldItem: id('ITEM_TONIC'),
      legendary: true,
      music: id('SEQ_BATTLE_GUARDIAN'),
    },
  ],
  trainers: [
    {
      id: id('TRAINER_SCOUT'),
      sourceIndex: 1,
      name: 'Tobin',
      class: id('TRAINER_CLASS_SCOUT'),
      gender: 'male',
      double: false,
      party: mon.trainerParty(1, 4, false, [
        { species: 'SPECIES_SKYLET', level: 3 },
        { species: 'SPECIES_BURROWBIT', level: 4 },
      ]),
      items: [],
      ai: 1,
      classPrize: 8,
      className: id('Text_Class_Scout'),
      encounterBgm: id('SEQ_EYES_MEET'),
      messages: { preBattle: id('Text_ScoutBefore'), defeat: id('Text_ScoutDefeat'), postBattle: id('Text_ScoutAfter') },
    },
  ],
  aiScripts: [fixtureAiScript(tid, mon.moves.map((m) => m.effect), mon.items.map((i) => i.holdEffect))],
  ui2d: [
    { id: id('ui2d/choose_starter/cursor'), atlas: id('ui2d/choose_starter/cursor.png'), cells: [{ x: 0, y: 0, w: 32, h: 32, ox: 16, oy: 16 }] },
    { id: id('ui2d/choose_starter/preview_window'), atlas: id('ui2d/choose_starter/preview_window.png'), cells: [{ x: 0, y: 0, w: 128, h: 128, ox: 0, oy: 0 }] },
    { id: id('ui2d/choose_starter/text_colors'), atlas: id('ui2d/choose_starter/text_colors.png'), cells: [{ x: 0, y: 0, w: 16, h: 1, ox: 0, oy: 0 }] },
    { id: id('ui2d/trainer_case/card'), atlas: id('ui2d/trainer_case/card.png'), cells: card.names.map((_, i) => ({ x: i * 256, y: 0, w: 256, h: card.height, ox: 0, oy: 0 })), names: card.names, textColors: card.textColors },
    ...boxArt.records,
    { id: id('ui2d/summary/ribbons'), atlas: id('ui2d/summary/ribbons.png'), cells: ribbonSheet.cells },
    ...cardArt.sheets.map(({ path, ...sheet }) => ({ id: id(`ui2d/${path}`), atlas: id(`ui2d/${path}.png`), ...sheet })),
    {
      id: id('ui2d/evolution/particles'),
      atlas: id('ui2d/evolution/particles.png'),
      cells: [{ x: 0, y: 0, w: 8, h: 8, ox: 0, oy: 0 }],
      emitters: Array.from({ length: 13 }, (_, i) => ({
        emission: 2, drawType: 0, aspect: 1, dbbScale: 0, scaleAnimDir: 0, circleAxis: 0, axis: [0, 0, 1], position: [0, 0, 0], count: i === 1 ? 2 : 1, radius: 0.5, velPos: 0.1, velAxis: 0,
        scale: 0.25, color: '#f8f0a0', alpha: 31, startDelay: 0, life: i === 1 ? 60 : 1, particleLife: 30, interval: 2, air: 500, texture: 0, hideParent: false, alphaAnim: { start: 31, mid: 31, end: 0, in: 1, out: 128 },
      })),
    },
    ...ui2d,
  ],
  pokemonSprites,
  battleBackgrounds,
  battleTerrains,
  fonts: [{ id: id('FONT_MESSAGE'), atlas: id('fonts/message.png'), ...fontMetrics }],
  titleScreens: [
    {
      id: id('TITLE_SCREEN'),
      model: { model: id('MODEL_TITLE'), camera: { position: [-60, 150, 300], target: [0, 40, 0], fovY: 34, near: 1, far: 3000 }, lights: [{ direction: [0.4, -0.5, -0.77], color: [1, 1, 1] }] },
    },
  ],
  newGame: [
    {
      id: id('NEW_GAME'),
      zone: id('HOME'),
      x: 19,
      z: 13,
      facing: 'down',
      money: 3000,
      names: { player: 'Robin', rival: 'Wren' },
      gender: 'male',
      playerSprite: { male: id('SPRITE_HERO'), female: id('SPRITE_HEROINE') },
      playerCycleSprite: { male: id('SPRITE_HERO'), female: id('SPRITE_HEROINE') },
      playerSurfSprite: { male: id('SPRITE_HERO'), female: id('SPRITE_HEROINE') },
      messageFont: id('FONT_MESSAGE'),
      trainerApproach: id('Battles_ApproachingTrainer'),
      pockets: mon.pockets,
      boxNames: mon.boxNameTexts.map((t) => t.id),
      pokeBall: id('ITEM_CAPTURE_ORB'),
      pokedexUnknown: mon.dexUnknown,
      repelWoreOff: id('Common_RepelWoreOff'),
      hatchEgg: id('Common_HatchEgg'),
      poisonFainted: id('Common_PoisonFainted'),
      ribbons: ribbonRecords.map((r) => ({ name: id(r.name), description: id(r.description) })),
      gameRecords: { scoreIncrements: Array.from({ length: GAME_RECORDS.scoreEvents }, (_, e) => e + 1), highLimit: Array.from({ length: GAME_RECORDS.count }, (_, i) => i % 2 === 0) },
      seals: {
        types: Array.from({ length: SEALS.count + 1 }, (_, i) => ({ sheet: 184 + Math.max(0, i - 1), name: i, particle: 37 + Math.max(0, i - 1), alphabet: i >= 50 && i <= 77, price: i >= 1 && i <= 49 ? 40 : 0, description: i >= 1 && i <= 49 ? i - 1 : 0 })),
        marts: Array.from({ length: 7 }, (_, d) => [1 + d, 8 + d, 15 + d, 22 + d]),
        trainerCapsules: [],
        delays: [0, 4, 8, 12, 12, 10, 10],
        ballOpen: [...Array.from({ length: 17 }, (_, i) => ({ particle: i + 1, emitters: 1 })), ...Array.from({ length: 3 }, () => ({ particle: 36, emitters: 1 }))],
      },
      objectives: {
        title: id('OpenSinnoh_Objective_Title'),
        explore: id('Objective_Explore'),
        steps: [
          { text: id('Objective_Warden'), done: [{ kind: 'var', var: id('VAR_STORY'), atLeast: 2 }] },
          { text: id('Objective_Grove'), done: [{ kind: 'var', var: id('VAR_STORY'), atLeast: 3 }] },
          { text: id('Objective_Lantern'), done: [{ kind: 'var', var: id('VAR_STORY'), atLeast: 4 }] },
        ],
      },
    },
  ],
  zones,
};

const manifest = {
  id: 'demo',
  name: 'OpenSinnoh Demo: The Lantern of Mossbrook',
  author: 'The OpenSinnoh contributors',
  description: 'A short original adventure that plays without a ROM.',
  version: '0.1.0',
  engine: '^1.0.0',
  dependencies: {},
  loadAfter: [],
};
writeFileSync(join(OUT, 'pack.json'), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(join(OUT, 'data.json'), JSON.stringify(data, null, 1) + '\n');
console.log(Object.entries(CHUNKS).map(([n, s]) => `${n}\n${s.canvas}`).join('\n\n'));
console.log('demo pack written to', OUT);
