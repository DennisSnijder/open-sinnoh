// The records of data.json, apart from the ground itself (isle.ts): zones, light, weather, cameras, people, trainers
// and wild Pokémon. What belongs to the game is named by its id (`platinum:...`); the engine finds it in the player's
// own copy.
import { SHORE, type Chunk, type Place } from './isle.ts';
import { MATTE, type Vec3 } from './lib/mesh.ts';
import { TEXTS } from './texts.ts';

export const M = 'aurora-isle';
const own = (name: string) => `${M}:${name}`;
const rom = (name: string) => `platinum:${name}`;
type Record_ = { id: string } & Record<string, unknown>;

// ---- What slides ----------------------------------------------------------------------------------------------------

const round = (v: number, places = 4) => Math.round(v * 10 ** places) / 10 ** places;
const steps = (n: number, at: (t: number) => number) => Array.from({ length: n }, (_, i) => round(at(i / n)));
const wave = (t: number) => Math.sin(t * 2 * Math.PI);

/** The sliding pictures, by material: `s` and `t` in picture widths and heights, `frames` in ticks (30 a second). */
export const scrolls: Record<string, { frames: number; s: number[] | number; t: number[] | number; alpha?: number[] }> = {
  sea: { frames: 960, s: steps(960, (t) => t), t: steps(960, (t) => wave(t * 2) * 0.05) },
  glint: { frames: 720, s: steps(720, (t) => -t), t: steps(720, (t) => t) },
  surf: { frames: 150, s: 0, t: steps(150, (t) => wave(t) * 0.1) },
  bands: { frames: 1200, s: steps(1200, (t) => t), t: steps(1200, (t) => wave(t) * 0.12) },
  streaks: { frames: 900, s: steps(900, (t) => wave(t) * 0.1), t: 0 },
  // The front curtain drifts one way and back, the back one the other; both breathe.
  'aurora-front': { frames: 1200, s: steps(1200, (t) => wave(t) * 0.35), t: steps(1200, (t) => wave(t * 2) * 0.02 - 0.02) },
  'aurora-back': { frames: 1500, s: steps(1500, (t) => wave(-t) * 0.4), t: 0 },
  // The fire's four pictures lie side by side: four ticks each.
  whirl: { frames: 40, s: steps(40, (t) => -t), t: 0 },
  flame: { frames: 20, s: steps(20, (t) => Math.floor(t * 4) / 4), t: 0 },
};

// ---- Light ----------------------------------------------------------------------------------------------------------

/** The light's direction is seen from the zone's camera: x to the right, y up, z towards the viewer. */
const KEY: Vec3 = [-0.4, -0.08, -0.91];
type Lamp = { color: Vec3; direction: Vec3 } | null;
const lights = (key: Vec3, fill: Vec3 | null, sky: Vec3 | null = null): { lights: Lamp[] } & Record<keyof typeof MATTE, readonly number[]> => ({
  lights: [{ color: key, direction: KEY }, fill && { color: fill, direction: [0.8, -0.3, -0.5] }, sky && { color: sky, direction: [0.1, -0.55, 0.83] }, null],
  ...MATTE,
});
const HOUR = 3600;
const DAY = lights([1, 0.98, 0.93], [0.14, 0.17, 0.26]);
const DUSK = lights([1, 0.74, 0.62], [0.18, 0.12, 0.3]);
const NIGHT = lights([0.38, 0.43, 0.66], [0.03, 0.06, 0.14], [0.08, 0.36, 0.27]);
/** Under the cloud: by day a grey light, by night a blue one. */
const GLOOM = lights([0.7, 0.74, 0.84], [0.05, 0.07, 0.14]);
const GLOOM_NIGHT = lights([0.4, 0.45, 0.66], [0.03, 0.05, 0.12]);
const LIGHTS: Record_[] = [
  { id: own('LIGHT_DARK'), ...GLOOM, schedule: [{ until: 5 * HOUR, ...GLOOM_NIGHT }, { until: 18 * HOUR, ...GLOOM }, { until: 24 * HOUR, ...GLOOM_NIGHT }] },
  { id: own('LIGHT_LIT'), ...DAY, schedule: [{ until: 4 * HOUR, ...NIGHT }, { until: 8 * HOUR, ...DUSK }, { until: 17 * HOUR, ...DAY }, { until: 20 * HOUR, ...DUSK }, { until: 24 * HOUR, ...NIGHT }] },
  { id: own('LIGHT_NIGHT'), ...NIGHT },
  { id: own('LIGHT_CAVE'), ...lights([0.68, 0.74, 0.86], [0.1, 0.16, 0.24]) },
  { id: own('LIGHT_HOUSE'), ...lights([0.98, 0.82, 0.6], [0.16, 0.08, 0.02]) },
];

// ---- Weather and cameras --------------------------------------------------------------------------------------------

const cells = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i * 8, y: 0, w: 8, h: 8, ox: 0, oy: 0 }));
const WEATHERS: Record_[] = [
  {
    id: own('WEATHER_SNOWFALL'),
    name: 'SNOWFALL',
    particles: { kind: 'snow', count: 20, sprites: { image: own('weather/flakes.png'), cells: cells(4), frames: [3, 2, 1, 0] }, spawner: { load: [1, 10], steady: [1, 10], prewarm: [24, 2, 20] } },
  },
  {
    // Ice glittering in clear air. The first four frames are the small ones the engine strews outside the bright band.
    id: own('WEATHER_GLITTER'),
    name: 'GLITTER',
    fair: true,
    particles: { kind: 'hail', count: 10, sprites: { image: own('weather/sparkles.png'), cells: cells(8), frames: [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3] }, spawner: { load: [1, 5], steady: [1, 5], prewarm: [10, 2, 6] } },
  },
];

const camera = (name: string, distance: number, pitch: number, fovY: number, yaw = 0, far = 1800, near = 80): Record_ => ({ id: own(name), distance, angle: [-pitch, yaw, 0], projection: 'perspective', fovY, near, far });
const CAMERAS: Record_[] = [
  camera('CAMERA_ISLE', 660, 55, 17),
  camera('CAMERA_NEAR', 470, 42, 20),
  // At the top the camera sinks until the sky is in the picture.
  camera('CAMERA_SUMMIT', 300, 17, 46, 0, 4200, 30),
  camera('CAMERA_CAVE', 560, 56, 19),
  camera('CAMERA_WRECK', 420, 50, 24, 0, 1400),
];

/** Where the camera comes closer, in the island's own tiles. */
const REGIONS = [
  { x: 17, z: 9, width: 25, height: 11, camera: 'CAMERA_SUMMIT', blend: 70 },
  { x: 52, z: 47, width: 6, height: 5, camera: 'CAMERA_NEAR', blend: 40 },
  { x: 16, z: 31, width: 6, height: 4, camera: 'CAMERA_NEAR', blend: 40 },
  { x: 41, z: 36, width: 6, height: 4, camera: 'CAMERA_NEAR', blend: 40 },
];

// ---- People and things ----------------------------------------------------------------------------------------------

type Facing = 'up' | 'down' | 'left' | 'right';
const STAND: Record<Facing, number> = { up: 14, down: 15, left: 16, right: 17 };
/** Looks around. */
const LOOKS = 2;
interface Person {
  /** A script label of this pack; its flag hides it. */
  label?: string;
  hidden?: string;
  facing?: Facing;
  moves?: number;
  range?: [number, number];
  trainer?: string;
  sight?: number;
  y?: number;
}
const person = (localId: number, sprite: string, x: number, z: number, y: number, p: Person = {}) => ({
  localId,
  sprite: sprite.includes(':') ? sprite : rom(`OBJ_EVENT_GFX_${sprite}`),
  movementType: p.moves ?? STAND[p.facing ?? 'down'],
  trainerType: p.sight ? 1 : 0,
  ...(p.trainer && { trainer: { id: own(p.trainer), battler: 0 } }),
  ...(p.hidden && { hideFlag: own(p.hidden) }),
  ...(p.label && { label: own(p.label) }),
  facing: p.facing ?? 'down',
  data: [p.sight ?? 0, 0, 0],
  range: { x: p.range?.[0] ?? 0, z: p.range?.[1] ?? 0 },
  x,
  z,
  y,
});
const spot = (label: string, x: number, z: number, y: number) => ({ label: own(label), kind: 'interact', x, z, y, facing: 'any' });
const step = (label: string, x: number, z: number, width: number, length: number, y: number, when = 'VAR_ZERO', value = 0) => ({ label: own(label), x, z, width, length, y, var: own(when), value });

/** The island's events lie in its matrix's tiles, `SHORE` east and south of its own map's. */
const ashore = <T extends { x: number; z: number }>(list: T[]): T[] => list.map((e) => ({ ...e, x: e.x + SHORE, z: e.z + SHORE }));

const thing = (name: string) => own(`THING_${name}`);
/** What is on the island in every state. */
const lanternThings = [
  person(20, thing('LANTERN_LIGHT'), 55, 48, 16, { hidden: 'FLAG_DARK_REEF' }),
  person(21, thing('LANTERN_LIGHT'), 18, 31, 48, { hidden: 'FLAG_DARK_WOOD' }),
];
const always = [
  spot('Lantern_Reef', 55, 48, 16),
  spot('Lantern_Wood', 18, 31, 48),
  spot('Tideline', 14, 45, 16),
  spot('Sign', 34, 46, 16),
  spot('Snowman', 23, 48, 16),
  spot('Fire', 27, 48, 16),
];
const halvard = person(1, 'SAILOR', 33, 55, 16, { label: 'Isle_Halvard', facing: 'left' });
const balls = [
  person(30, 'POKEBALL', 12, 36, 48, { label: 'Item_IceHeal', hidden: 'FLAG_ITEM_ICE_HEAL' }),
  person(31, 'POKEBALL', 53, 33, 16, { label: 'Item_StarPiece', hidden: 'FLAG_ITEM_STAR_PIECE' }),
];

const zone = (name: string, z: Record<string, unknown>): Record_ => ({
  id: own(name),
  name: 'Aurora Isle',
  follow: 'allow',
  noFishing: true,
  flags: { bike: false, running: true, escapeRope: false, fly: false },
  battleBackground: rom('BACKGROUND_SNOW'),
  mapScripts: { onFrame: [] },
  mapPopup: { label: 1002, window: rom('ui2d/map_popups/route'), onWarp: true },
  ...z,
});
const music = (day: string, night = day) => ({ day: rom(`SEQ_${day}`), night: rom(`SEQ_${night}`) });
const isleZone = (name: string, z: Record<string, unknown>, events: Record<'bgs' | 'objects' | 'warps' | 'coords', { x: number; z: number }[]>) =>
  zone(name, {
    camera: own('CAMERA_ISLE'),
    mapType: 'outdoors',
    cameraRegions: ashore(REGIONS).map((r) => ({ ...r, camera: own(r.camera) })),
    ...z,
    events: { bgs: ashore(events.bgs), objects: ashore(events.objects), warps: ashore(events.warps), coords: ashore(events.coords) },
  });
/** The house and the cave come in two, before and after: a way out leads to one place only. */
const doors = (after: string) => [
  { x: 34, z: 31, toZone: own(`HOUSE${after}`), toWarp: 0 },
  { x: 43, z: 36, toZone: own(`CAVE${after}`), toWarp: 0 },
];

const ZONES: Record_[] = [
  isleZone(
    'ISLE',
    {
      matrix: own('MATRIX_DARK'),
      area: own('AREA_DARK'),
      weather: own('WEATHER_SNOWFALL'),
      music: music('D_LAKE'),
      encounters: own('ENCOUNTERS_ISLE'),
      mapScripts: { onFrame: [{ var: own('VAR_ARRIVED'), value: 0, label: own('Isle_Arrival') }] },
    },
    {
      bgs: [...always, spot('TowerDark', 31, 15, 96)],
      objects: [
        halvard,
        person(2, 'SCIENTIST_F', 28, 47, 16, { label: 'Linnea', facing: 'down' }),
        person(3, 'FISHERMAN', 53, 50, 16, { label: 'Osvald', facing: 'right' }),
        person(4, 'SKIER_M', 21, 34, 48, { label: 'Anders', facing: 'right', trainer: 'TRAINER_ANDERS', sight: 4 }),
        ...lanternThings,
        person(22, thing('ICE_WALL'), 29, 27, 48, { label: 'IceWall', hidden: 'FLAG_ICE_GONE' }),
        person(23, thing('ICE_WALL'), 30, 27, 48, { label: 'IceWall', hidden: 'FLAG_ICE_GONE' }),
        person(24, thing('TOWER_LIGHT'), 31, 13, 96, { hidden: 'FLAG_TOWER_DARK' }),
        person(5, own('SPRITE_FROSLASS'), 31, 16, 96, { label: 'Froslass', hidden: 'FLAG_HIDE_FROSLASS' }),
        ...balls,
      ],
      warps: doors(''),
      coords: [step('Summit', 24, 19, 14, 1, 96, 'VAR_QUEST', 2)],
    },
  ),
  // The night of the lamp: only the summit is open.
  isleZone(
    'SUMMIT_NIGHT',
    {
      matrix: own('MATRIX_NIGHT'),
      area: own('AREA_NIGHT'),
      weather: own('WEATHER_GLITTER'),
      music: music('EV_LEGEND'),
      mapPopup: { label: 1002, window: rom('ui2d/map_popups/route'), onWarp: false },
      mapScripts: { onFrame: [{ var: own('VAR_QUEST'), value: 3, label: own('Night_Scene') }] },
    },
    {
      bgs: [spot('TowerLit', 31, 15, 96), spot('Night_Telescope', 37, 15, 96)],
      objects: [person(2, 'SCIENTIST_F', 30, 22, 80, { label: 'Night_Linnea', facing: 'up' }), ...lanternThings, person(24, thing('TOWER_LIGHT'), 31, 13, 96)],
      warps: [],
      coords: [step('Night_Down', 29, 21, 2, 1, 96)],
    },
  ),
  isleZone(
    'ISLE_LIT',
    {
      matrix: own('MATRIX_LIT'),
      area: own('AREA_LIT'),
      weather: own('WEATHER_GLITTER'),
      music: music('CITY11_D', 'D_LAKE'),
      encounters: own('ENCOUNTERS_LIT'),
      mapScripts: { onTransition: own('Lit_OnTransition'), onFrame: [] },
    },
    {
      bgs: [...always, spot('TowerLit', 31, 15, 96), spot('Telescope', 37, 15, 96)],
      objects: [
        halvard,
        person(2, 'SCIENTIST_F', 36, 16, 96, { label: 'Linnea', facing: 'up' }),
        person(3, 'FISHERMAN', 34, 17, 96, { label: 'Osvald', facing: 'up' }),
        person(4, 'SKIER_M', 21, 34, 48, { label: 'Anders', facing: 'right' }),
        person(6, 'ACE_TRAINER_SNOW_F', 18, 33, 48, { label: 'Solveig', facing: 'up', trainer: 'TRAINER_SOLVEIG' }),
        person(7, 'SNOWPOINT_NPC_F', 29, 47, 16, { label: 'VisitorMother', facing: 'left' }),
        person(8, 'SNOWPOINT_NPC_M', 24, 49, 16, { label: 'VisitorChild', moves: LOOKS }),
        ...lanternThings,
        person(24, thing('TOWER_LIGHT'), 31, 13, 96),
        person(25, thing('NAMEPLATE'), 33, 16, 96, { label: 'Nameplate' }),
        person(5, own('SPRITE_FROSLASS'), 27, 11, 96, { label: 'NightVisit', facing: 'up', hidden: 'FLAG_HIDE_VISIT' }),
        ...balls,
      ],
      warps: doors('_LIT'),
      coords: [],
    },
  ),
  ...['', '_LIT'].flatMap((after) => [
    zone(`HOUSE${after}`, {
      matrix: own('MATRIX_HOUSE'),
      area: own('AREA_HOUSE'),
      camera: rom('CAMERA_TYPE_INTERIOR_ORTHOGRAPHIC'),
      mapType: 'indoors',
      follow: 'height-restrict',
      weather: rom('OVERWORLD_WEATHER_CLEAR'),
      music: music('PL_PIANO'),
      flags: { bike: false, running: false, escapeRope: false, fly: false },
      mapPopup: { label: 1002, window: rom('ui2d/map_popups/route'), onWarp: false },
      events: {
        bgs: [spot('Log', 4, 6, 0), spot('Stove', 2, 3, 0), spot('ModelBoat', 7, 3, 0), spot('Bed', 9, 4, 0)],
        objects: [person(1, 'BOOK', 4, 6, 12)],
        warps: [{ x: 5, z: 9, toZone: own(`ISLE${after}`), toWarp: 0 }],
        coords: [],
      },
    }),
    zone(`CAVE${after}`, {
      matrix: own('MATRIX_CAVE'),
      area: own('AREA_CAVE'),
      camera: own('CAMERA_CAVE'),
      mapType: 'cave',
      weather: rom('OVERWORLD_WEATHER_CLEAR'),
      music: music('D_RYAYHY'),
      encounters: own('ENCOUNTERS_CAVE'),
      battleBackground: rom('BACKGROUND_CAVE_3'),
      cameraRegions: [{ x: 16, z: 2, width: 13, height: 7, camera: own('CAMERA_WRECK'), blend: 50 }],
      cameraBounds: { x: 4, z: 0, width: 26, height: 32 },
      mapPopup: { label: 1002, window: rom('ui2d/map_popups/cave'), onWarp: false },
      events: {
        bgs: [spot('Lantern_Cave', 26, 6, 16), ...[18, 19, 20, 21, 22, 23, 24, 25].map((x) => spot('Wreck', x, 5, 16))],
        objects: [
          person(1, 'RUIN_MANIAC', 16, 22, 16, { label: 'Brand', facing: 'down', trainer: 'TRAINER_BRAND', sight: 4 }),
          person(20, thing('LANTERN_LIGHT'), 26, 6, 16, { hidden: 'FLAG_DARK_CAVE' }),
          person(30, 'POKEBALL', 7, 4, 16, { label: 'Item_NeverMeltIce', hidden: 'FLAG_ITEM_NEVERMELTICE' }),
        ],
        warps: [15, 16].map((x) => ({ x, z: 30, toZone: own(`ISLE${after}`), toWarp: 1 })),
        coords: [],
      },
    }),
  ]),
];

// ---- Trainers and wild Pokémon --------------------------------------------------------------------------------------

const trainer = (name: string, who: { class: string; gender: 'male' | 'female'; classText: number; prize: number; music: string; ai: number }, party: [species: string, level: number][]): Record_ => ({
  id: own(`TRAINER_${name.toUpperCase()}`),
  name: name.toUpperCase(),
  class: rom(`TRAINER_CLASS_${who.class}`),
  gender: who.gender,
  double: false,
  party: party.map(([species, level], i) => ({ species: rom(`SPECIES_${species}`), level, ivs: 12, pid: 0x6b20 + level * 0x101 + i, otId: 0x4a11, ballSeal: 0 })),
  items: [],
  ai: who.ai,
  classPrize: who.prize,
  className: rom(`pl_msg_00000619_000${who.classText}`),
  messages: { defeat: own(`Text_${name}Defeat`) },
  encounterBgm: rom(`SEQ_${who.music}`),
  defeatedFlag: own(`FLAG_BEAT_${name.toUpperCase()}`),
  // Solveig waits to be talked to.
  ...(name !== 'Solveig' && { approach: own(`${name}_Spots`) }),
});
const TRAINERS = [
  trainer('Anders', { class: 'SKIER_MALE', gender: 'male', classText: 55, prize: 8, music: 'EYE_SPORT', ai: 1 }, [['SNOVER', 33], ['SNEASEL', 34]]),
  trainer('Brand', { class: 'RUIN_MANIAC', gender: 'male', classText: 48, prize: 12, music: 'EYE_MOUNT', ai: 7 }, [['GRAVELER', 33], ['SABLEYE', 33], ['PILOSWINE', 35]]),
  trainer('Solveig', { class: 'ACE_TRAINER_SNOW_FEMALE', gender: 'female', classText: 54, prize: 15, music: 'EYE_ELITE', ai: 7 }, [['GLACEON', 40], ['DEWGONG', 40], ['LAPRAS', 42]]),
];

/** Twelve slots, by the DS's chances: 20, 20, 10, 10, 10, 10, 5, 5, 4, 4, 1 and 1 in a hundred. */
const wild = (name: string, landRate: number, land: [species: string, level: number][]): Record_ => ({
  id: own(`ENCOUNTERS_${name}`),
  landRate,
  land: land.map(([species, level]) => ({ species: rom(`SPECIES_${species}`), minLevel: level, maxLevel: level })),
  surfRate: 0,
  surf: [],
  oldRod: { rate: 0, slots: [] },
  goodRod: { rate: 0, slots: [] },
  superRod: { rate: 0, slots: [] },
  variants: {},
});
const ENCOUNTERS = [
  wild('ISLE', 25, [['SNOVER', 31], ['SWINUB', 31], ['SNORUNT', 31], ['SWINUB', 32], ['SNOVER', 32], ['SNORUNT', 32], ['SNEASEL', 32], ['SNEASEL', 33], ['SNORUNT', 33], ['SNOVER', 33], ['SNEASEL', 34], ['SNORUNT', 34]]),
  wild('LIT', 25, [['SNORUNT', 32], ['SWINUB', 32], ['SNOVER', 32], ['STANTLER', 32], ['SNORUNT', 33], ['CLEFAIRY', 32], ['STANTLER', 33], ['SNEASEL', 33], ['CLEFAIRY', 34], ['SNEASEL', 34], ['DELIBIRD', 33], ['DELIBIRD', 34]]),
  wild('CAVE', 7, [['GOLBAT', 31], ['SWINUB', 31], ['GRAVELER', 31], ['SNORUNT', 31], ['SWINUB', 32], ['GOLBAT', 32], ['SABLEYE', 32], ['SNORUNT', 33], ['SABLEYE', 33], ['PILOSWINE', 33], ['PILOSWINE', 34], ['PILOSWINE', 34]]),
];

// ---- Movements ------------------------------------------------------------------------------------------------------

const MOVEMENTS: Record<string, [op: string, count: number][]> = {
  FaceUp: [['face_north', 1]],
  LinneaUp: [['walk_normal_north', 3], ['face_north', 1]],
  ArrivalPan: [['walk_slow_north', 6], ['delay_32', 2]],
  ArrivalBack: [['walk_fast_south', 6]],
};

const FLAGS: Record<string, boolean> = {
  FLAG_DARK_REEF: true,
  FLAG_DARK_WOOD: true,
  FLAG_DARK_CAVE: true,
  FLAG_TOWER_DARK: true,
  FLAG_ICE_GONE: false,
  FLAG_HIDE_FROSLASS: true,
  FLAG_HIDE_VISIT: true,
  FLAG_CAUGHT: false,
  FLAG_READ_LOG: false,
  FLAG_ITEM_ICE_HEAL: false,
  FLAG_ITEM_STAR_PIECE: false,
  FLAG_ITEM_NEVERMELTICE: false,
  FLAG_BEAT_ANDERS: false,
  FLAG_BEAT_BRAND: false,
  FLAG_BEAT_SOLVEIG: false,
};

// ---- All of it ------------------------------------------------------------------------------------------------------

export interface Built {
  props: string[];
  sprites: string[];
  chunks: Record<string, Chunk>;
  matrices: Record<string, Place>;
  /** The sliding materials of each model. */
  sliding: Record<string, string[]>;
}

export function records({ props, sprites, chunks, matrices, sliding }: Built): Record<string, Record_[]> {
  const model = (name: string): Record_ => ({ id: own(`models/${name}`), gltf: own(`models/${name}.gltf`), ...(sliding[name]!.length && { animations: sliding[name]!.map((m) => own(`slide/${m}`)) }) });
  const land = (name: string) => `land-${name.toLowerCase().replace('_', '-')}`;
  const clips: Record<string, unknown> = {
    door: { animations: { open: { clip: 'open', ticks: 10 }, close: { clip: 'close', ticks: 10 } }, doorSounds: { open: 1512, close: 1513 } },
    boat: { animations: { loop: { clip: 'rock', ticks: 120, loop: true } } },
  };
  const area = (name: string): Record_ => ({ id: own(`AREA_${name}`), light: own(`LIGHT_${name}`) });
  return {
    zones: ZONES,
    matrices: [
      ...Object.entries(matrices).map(([name, m]) => ({ id: own(`MATRIX_${name}`), width: m.width, height: m.height, chunks: m.chunks.map((c) => c && own(`land/${c}`)) })),
      // The lamp is lit: the night's sky from eight in the evening to four (the hours get_time_of_day calls night).
      { id: own('MATRIX_LIT'), width: matrices.DAY!.width, height: matrices.DAY!.height, chunks: matrices.DAY!.chunks.map((c) => c && own(`land/${c}`)), variants: [{ matrix: own('MATRIX_NIGHT'), when: [{ from: 20 * 3600, until: 4 * 3600 }] }] },
    ],
    chunks: Object.entries(chunks).map(([name, c]) => ({ id: own(`land/${name}`), tiles: c.tiles, terrain: c.terrain, model: own(`models/${land(name)}`), props: c.props })),
    areas: ['DARK', 'LIT', 'NIGHT', 'CAVE', 'HOUSE'].map(area),
    lights: LIGHTS,
    weathers: WEATHERS,
    cameras: CAMERAS,
    models: [...props, ...sprites, ...Object.keys(chunks).map(land)].map(model),
    props: props.map((name) => ({ id: own(name), model: own(`models/${name}`), ...(clips[name] as object | undefined) })),
    textureAnimations: Object.entries(scrolls).map(([material, a]) => ({ id: own(`slide/${material}`), kind: 'scroll', material, frames: a.frames, translateS: a.s, translateT: a.t })),
    sprites: [
      ...sprites.map((name) => ({ id: thing(name.toUpperCase().replace('-', '_')), model: own(`models/${name}`) })),
      { id: own('SPRITE_FROSLASS'), species: rom('SPECIES_FROSLASS'), fallback: thing('WHIRL') },
    ],
    encounters: ENCOUNTERS,
    staticEncounters: [{ id: own('FROSLASS'), species: rom('SPECIES_FROSLASS'), level: 38, moves: ['ICE_SHARD', 'OMINOUS_WIND', 'CONFUSE_RAY', 'ICY_WIND'].map((m) => rom(`MOVE_${m}`)), legendary: true, music: rom('SEQ_BA_SECRET2') }],
    trainers: TRAINERS,
    movements: Object.entries(MOVEMENTS).map(([name, list]) => ({ id: own(`MV_${name}`), steps: list.map(([op, count]) => ({ op, count })) })),
    flags: [
      ...Object.entries(FLAGS).map(([name, initial]) => ({ id: own(name), initial, scope: 'saved' })),
      ...['FLAG_TODAY_TIDE', 'FLAG_TODAY_SPAR'].map((name) => ({ id: own(name), initial: false, scope: 'saved', daily: true })),
    ],
    // VAR_NIGHT, VAR_TIDE and VAR_SPAR do nothing since 1.1.0 (the clock and daily flags do): they stay for the saves of 1.0.0.
    vars: [...['VAR_QUEST', 'VAR_LAMPS', 'VAR_ARRIVED', 'VAR_NIGHT', 'VAR_TIDE', 'VAR_SPAR'].map((name) => ({ id: own(name), initial: 0, scope: 'saved' })), { id: own('VAR_ZERO'), initial: 0, scope: 'map' }],
    texts: Object.entries(TEXTS).map(([name, text]) => ({ id: own(`Text_${name}`), text })),
  };
}
