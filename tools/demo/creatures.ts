/**
 * The demo's creatures and their world (original: invented species, moves, items and numbers). The three starters
 * are the fixture's Mosslet, Emberkit and Dripling; Skylet and Burrowbit roam the meadow, Glimmit comes out at
 * night, and Wickwing, the lantern moth, guards the Glimmer Grove. Shapes follow the contracts' registries.
 */
import { PID_GENDER_FEMALE, PID_GENDER_MALE, trainerMonValues, type Stats } from '../../packages/core/src/index.ts';

const id = (s: string) => `demo:${s}`;
/** Descriptions, Pokédex and item texts (original), collected as the records are made. */
export const creatureTexts: { id: string; text: string }[] = [];
const text = (key: string, value: string) => {
  creatureTexts.push({ id: id(key), text: value });
  return id(key);
};
const stats = (hp: number, attack: number, defense: number, speed: number, spAttack: number, spDefense: number): Stats => ({ hp, attack, defense, speed, spAttack, spDefense });
const none = stats(0, 0, 0, 0, 0, 0);

/** Matchups ×10 (20 strong, 5 weak, 0 none), attacking type first. */
const CHART: Record<string, [string, 0 | 5 | 20][]> = {
  FIRE: [['FIRE', 5], ['WATER', 5], ['GRASS', 20], ['GROUND', 5]],
  WATER: [['FIRE', 20], ['WATER', 5], ['GRASS', 5], ['GROUND', 20]],
  GRASS: [['FIRE', 5], ['WATER', 20], ['GRASS', 5], ['FLYING', 5], ['GROUND', 20]],
  FLYING: [['GRASS', 20]],
  GROUND: [['FIRE', 20], ['GRASS', 5], ['FLYING', 0]],
};
export const types = ['NORMAL', 'FIRE', 'WATER', 'GRASS', 'FLYING', 'GROUND'].map((t, i) => ({
  id: id(`TYPE_${t}`),
  sourceIndex: i,
  name: t.charAt(0) + t.slice(1).toLowerCase(),
  matchups: (CHART[t] ?? []).map(([d, multiplier]) => ({ type: id(`TYPE_${d}`), multiplier, foresight: false })),
}));

export const abilities = (
  [
    ['SPROUT', 'Sprout', 'Its leaves drink in the sun.'],
    ['KINDLE', 'Kindle', 'A warm spark never goes out.'],
    ['RIPPLE', 'Ripple', 'It moves like water does.'],
    ['TAILWIND', 'Tailwind', 'It feels every breeze.'],
    ['BURROW', 'Burrow', 'It knows the ground well.'],
    ['WISP', 'Wisp', 'It drifts without a sound.'],
    ['LANTERN', 'Lantern Heart', 'It keeps a light for others.'],
  ] as const
).map(([n, name, desc], i) => ({ id: id(`ABILITY_${n}`), sourceIndex: i + 1, name, description: text(`Text_AbilityDesc_${n}`, desc) }));

export const natures = [
  { name: 'Even', up: null, down: null },
  { name: 'Bold', up: 'attack', down: 'spAttack' },
  { name: 'Steady', up: 'defense', down: 'speed' },
  { name: 'Quick', up: 'speed', down: 'defense' },
  { name: 'Clever', up: 'spAttack', down: 'attack' },
].map((n, i) => ({ id: id(`NATURE_${n.name.toUpperCase()}`), sourceIndex: i, ...n }));

export const growthRates = [
  { id: id('GROWTH_STEADY'), sourceIndex: 0, exp: Array.from({ length: 101 }, (_, n) => n ** 3) },
  { id: id('GROWTH_QUICK'), sourceIndex: 1, exp: Array.from({ length: 101 }, (_, n) => Math.floor((4 * n ** 3) / 5)) },
];

const key = (name: string) => name.toUpperCase().replace(/ /g, '_');
const move = (sourceIndex: number, name: string, type: string, category: 'physical' | 'special' | 'status', power: number, accuracy: number, pp: number, desc: string, extra: Record<string, unknown> = {}) => ({
  id: id(`MOVE_${key(name)}`),
  sourceIndex,
  name,
  type: id(`TYPE_${type}`),
  category,
  power,
  accuracy,
  pp,
  priority: 0,
  effect: id('BATTLE_EFFECT_HIT'),
  effectChance: 0,
  target: 'SINGLE_TARGET',
  flags: category === 'physical' ? ['MAKES_CONTACT', 'CAN_PROTECT'] : ['CAN_PROTECT'],
  contest: { effect: 0, type: 0 },
  description: text(`Text_MoveDesc_${key(name)}`, desc),
  ...extra,
});

export const moves = [
  move(1, 'Bop', 'NORMAL', 'physical', 40, 100, 35, 'A friendly bump\nwith the whole body.'),
  move(2, 'Stare', 'NORMAL', 'status', 0, 100, 30, 'A long look that\nlowers the foe\'s Defense.', { effect: id('BATTLE_EFFECT_LOWER_DEFENSE') }),
  move(3, 'Leaf Tap', 'GRASS', 'physical', 40, 100, 25, 'A quick slap with\na springy leaf.'),
  move(4, 'Ember Flick', 'FIRE', 'special', 40, 100, 25, 'A flick of tiny\nembers at the foe.'),
  move(5, 'Drizzle Jet', 'WATER', 'special', 40, 100, 25, 'A thin jet of\ncool water.'),
  move(6, 'Gust Peck', 'FLYING', 'physical', 35, 100, 35, 'A peck that rides\na gust of wind.'),
  move(7, 'Dig Paw', 'GROUND', 'physical', 45, 95, 20, 'Big paws throw up\nclods of earth.'),
  move(8, 'Quick Dash', 'NORMAL', 'physical', 40, 100, 30, 'A dash so fast it\nalways goes first.', { priority: 1 }),
  move(9, 'Bark Shield', 'GRASS', 'status', 0, 0, 20, 'Hardens its skin\nlike bark. Raises\nDefense.', { effect: id('BATTLE_EFFECT_RAISE_DEFENSE'), target: 'USER' }),
  move(10, 'Hum', 'NORMAL', 'status', 0, 100, 40, 'A soothing hum that\nlowers the foe\'s Attack.', { effect: id('BATTLE_EFFECT_LOWER_ATTACK') }),
  move(11, 'Glow Dust', 'FIRE', 'status', 0, 100, 20, 'Shimmering dust that\nlowers accuracy.', { effect: id('BATTLE_EFFECT_LOWER_ACCURACY') }),
  move(12, 'Vine Lash', 'GRASS', 'physical', 55, 100, 20, 'A lash with a\nlong, green vine.'),
  move(13, 'Flame Pounce', 'FIRE', 'physical', 55, 100, 20, 'A pounce wrapped in\nwarm flame.'),
  move(14, 'Bubble Spray', 'WATER', 'special', 55, 100, 20, 'A spray of bursting\nbubbles.'),
  move(15, 'Lantern Blaze', 'FIRE', 'special', 45, 100, 15, 'A warm light that\nflares into flame.'),
  move(16, 'Wing Flutter', 'FLYING', 'special', 40, 100, 20, 'Wings stir a gust\nof glittering air.'),
];

const learnset = (...pairs: [number, string][]) => pairs.map(([level, m]) => ({ level, move: id(`MOVE_${m}`) }));
const base = {
  catchRate: 190,
  baseExp: 60,
  heldItems: { common: null, rare: null },
  hatchCycles: 20,
  baseFriendship: 70,
  eggGroups: [id('EGG_GROUP_FIELD'), id('EGG_GROUP_FIELD')],
  safariFleeRate: 0,
  evolutions: [] as unknown[],
  eggMoves: [] as string[],
  tms: [] as string[],
};

/** Pokédex numbers: decimetres, hectograms, body shape. */
const DEX: Record<string, [number, number, number]> = {
  MOSSLET: [5, 65, 0],
  EMBERKIT: [6, 80, 0],
  DRIPLING: [4, 55, 2],
  SKYLET: [3, 20, 5],
  BURROWBIT: [4, 45, 0],
  GLIMMIT: [3, 4, 2],
  WICKWING: [12, 180, 9],
};
const noArea = { fields: [], dungeons: [] };
const dexSize = (dm: number) => {
  const s = { trainerScale: 256, trainerY: 9, pokemonScale: Math.round((256 * 14) / dm), pokemonY: 20 };
  return { male: s, female: s };
};
const dex = (name: string, category: string, entry: string, height: string, weight: string) => {
  const [dm, hg, shape] = DEX[name]!;
  return {
    dex: {
      category: text(`Text_DexCategory_${name}`, category),
      description: text(`Text_DexEntry_${name}`, entry),
      heightText: text(`Text_DexHeight_${name}`, height),
      weightText: text(`Text_DexWeight_${name}`, weight),
      height: dm,
      weight: hg,
      shape,
      footprint: null,
      size: dexSize(dm),
      area: { morning: noArea, day: noArea, night: noArea, special: noArea, specialNational: noArea },
    },
  };
};

export const species = [
  {
    ...base,
    id: id('SPECIES_NONE'),
    eggSpecies: id('SPECIES_NONE'),
    sourceIndex: 0,
    name: '-----',
    baseStats: stats(1, 1, 1, 1, 1, 1),
    types: [id('TYPE_NORMAL'), id('TYPE_NORMAL')],
    evYield: none,
    genderRatio: 255,
    growthRate: id('GROWTH_STEADY'),
    abilities: [null, null],
    learnset: [],
  },
  {
    ...base,
    id: id('SPECIES_MOSSLET'),
    eggSpecies: id('SPECIES_MOSSLET'),
    sourceIndex: 1,
    starterSlot: 0,
    catchRate: 45,
    name: 'Mosslet',
    ...dex('MOSSLET', 'Moss', 'It naps in damp shade and\nwakes when the moss on its\nback needs sun.', '1\'08"', '14.3 lbs.'),
    regionalDex: 1,
    baseStats: stats(45, 49, 52, 45, 65, 65),
    types: [id('TYPE_GRASS'), id('TYPE_GRASS')],
    evYield: { ...none, spAttack: 1 },
    genderRatio: 31,
    growthRate: id('GROWTH_STEADY'),
    abilities: [id('ABILITY_SPROUT'), null],
    learnset: learnset([1, 'BOP'], [3, 'STARE'], [5, 'LEAF_TAP'], [9, 'BARK_SHIELD'], [12, 'VINE_LASH']),
  },
  {
    ...base,
    id: id('SPECIES_EMBERKIT'),
    eggSpecies: id('SPECIES_EMBERKIT'),
    sourceIndex: 2,
    starterSlot: 1,
    catchRate: 45,
    name: 'Emberkit',
    ...dex('EMBERKIT', 'Spark', 'Its tail glows warmer when it\nis pleased. It sleeps curled\naround the flame.', '1\'10"', '17.6 lbs.'),
    regionalDex: 2,
    baseStats: stats(41, 54, 43, 63, 60, 50),
    types: [id('TYPE_FIRE'), id('TYPE_FIRE')],
    evYield: { ...none, speed: 1 },
    genderRatio: 31,
    growthRate: id('GROWTH_STEADY'),
    abilities: [id('ABILITY_KINDLE'), null],
    learnset: learnset([1, 'BOP'], [1, 'STARE'], [5, 'EMBER_FLICK'], [9, 'QUICK_DASH'], [12, 'FLAME_POUNCE']),
  },
  {
    ...base,
    id: id('SPECIES_DRIPLING'),
    eggSpecies: id('SPECIES_DRIPLING'),
    sourceIndex: 3,
    starterSlot: 2,
    catchRate: 45,
    name: 'Dripling',
    ...dex('DRIPLING', 'Puddle', 'It hops between puddles and\nspits small jets at anything\nthat looks dry.', '1\'05"', '12.1 lbs.'),
    regionalDex: 3,
    baseStats: stats(53, 51, 55, 40, 61, 56),
    types: [id('TYPE_WATER'), id('TYPE_WATER')],
    evYield: { ...none, spAttack: 1 },
    genderRatio: 31,
    growthRate: id('GROWTH_STEADY'),
    abilities: [id('ABILITY_RIPPLE'), null],
    learnset: learnset([1, 'BOP'], [4, 'STARE'], [5, 'DRIZZLE_JET'], [9, 'HUM'], [12, 'BUBBLE_SPRAY']),
  },
  {
    ...base,
    id: id('SPECIES_SKYLET'),
    eggSpecies: id('SPECIES_SKYLET'),
    sourceIndex: 4,
    name: 'Skylet',
    ...dex('SKYLET', 'Breeze', 'It rides the wind over open\nfields and calls in short,\nbright chirps.', '1\'00"', '4.4 lbs.'),
    regionalDex: 4,
    baseStats: stats(40, 55, 30, 60, 30, 30),
    types: [id('TYPE_NORMAL'), id('TYPE_FLYING')],
    evYield: { ...none, speed: 1 },
    genderRatio: 127,
    growthRate: id('GROWTH_QUICK'),
    abilities: [id('ABILITY_TAILWIND'), null],
    learnset: learnset([1, 'GUST_PECK'], [1, 'STARE'], [5, 'QUICK_DASH']),
  },
  {
    ...base,
    id: id('SPECIES_BURROWBIT'),
    eggSpecies: id('SPECIES_BURROWBIT'),
    sourceIndex: 5,
    name: 'Burrowbit',
    ...dex('BURROWBIT', 'Tunnel', 'It digs long tunnels under\nmeadows and hoards round\npebbles in them.', '1\'04"', '9.9 lbs.'),
    regionalDex: 5,
    baseStats: stats(59, 45, 40, 31, 35, 40),
    types: [id('TYPE_NORMAL'), id('TYPE_GROUND')],
    evYield: { ...none, hp: 1 },
    genderRatio: 127,
    growthRate: id('GROWTH_QUICK'),
    abilities: [id('ABILITY_BURROW'), null],
    learnset: learnset([1, 'BOP'], [3, 'DIG_PAW'], [6, 'STARE'], [9, 'QUICK_DASH']),
  },
  {
    ...base,
    id: id('SPECIES_GLIMMIT'),
    eggSpecies: id('SPECIES_GLIMMIT'),
    sourceIndex: 6,
    name: 'Glimmit',
    ...dex('GLIMMIT', 'Ember', 'A spark that floats over the\ngrass after dark. Many think\nit is a lost lantern\'s light.', '1\'00"', '0.9 lbs.'),
    regionalDex: 6,
    baseStats: stats(38, 30, 35, 70, 58, 50),
    types: [id('TYPE_FIRE'), id('TYPE_FIRE')],
    evYield: { ...none, speed: 1 },
    genderRatio: 255,
    growthRate: id('GROWTH_QUICK'),
    abilities: [id('ABILITY_WISP'), null],
    learnset: learnset([1, 'EMBER_FLICK'], [1, 'GLOW_DUST'], [7, 'QUICK_DASH']),
  },
  {
    ...base,
    id: id('SPECIES_WICKWING'),
    eggSpecies: id('SPECIES_WICKWING'),
    sourceIndex: 7,
    catchRate: 120,
    baseExp: 140,
    baseFriendship: 100,
    name: 'Wickwing',
    ...dex('WICKWING', 'Lantern', 'The guardian of the Glimmer\nGrove. Once a year it lends\nits light to the old lantern.', '3\'11"', '39.7 lbs.'),
    regionalDex: 7,
    baseStats: stats(60, 40, 50, 55, 58, 55),
    types: [id('TYPE_FIRE'), id('TYPE_FLYING')],
    evYield: { ...none, spAttack: 2 },
    genderRatio: 255,
    growthRate: id('GROWTH_STEADY'),
    abilities: [id('ABILITY_LANTERN'), null],
    eggGroups: [id('EGG_GROUP_UNDISCOVERED'), id('EGG_GROUP_UNDISCOVERED')],
    learnset: learnset([1, 'WING_FLUTTER'], [1, 'GLOW_DUST'], [1, 'HUM'], [8, 'LANTERN_BLAZE']),
  },
  {
    ...base,
    id: id('SPECIES_EGG'),
    eggSpecies: id('SPECIES_EGG'),
    sourceIndex: 494,
    name: 'Egg',
    baseStats: stats(10, 10, 10, 10, 10, 10),
    types: [id('TYPE_NORMAL'), id('TYPE_NORMAL')],
    evYield: none,
    genderRatio: 255,
    growthRate: id('GROWTH_STEADY'),
    eggGroups: [id('EGG_GROUP_UNDISCOVERED'), id('EGG_GROUP_UNDISCOVERED')],
    abilities: [null, null],
    learnset: [],
  },
];
export const dexUnknown = { category: text('Text_DexCategory_Unknown', '?????'), height: text('Text_DexHeight_Unknown', '?\'??"'), weight: text('Text_DexWeight_Unknown', '????.? lbs.') };

/** Items: name, pocket, price, description, icon colour, extra fields. */
const ITEMS: [string, string, number, string, [number, number, number], Record<string, unknown>][] = [
  ['Capture Orb', 'balls', 200, 'A glass orb that holds a\nwild companion.', [208, 72, 64], { battleUse: 1, battlePocket: 1 }],
  ['Tonic', 'medicine', 300, 'A bitter tonic that restores\n20 HP of one companion.', [96, 176, 220], { fieldUse: 1, battleUse: 2, battlePocket: 4, partyUse: { flags: ['hpRestore'], stages: {}, evs: {}, hp: 20, pp: 0, friendship: [0, 0, 0] } }],
  ['Calm Spray', 'items', 350, 'A spray that keeps weak wild\ncompanions away for 100 steps.', [170, 140, 220], { fieldUse: 19, holdParam: 100 }],
  ['Lantern Spark', 'key_items', 0, 'A warm spark from the\nguardian of the grove.', [255, 190, 80], { preventToss: true }],
];
export const items = ITEMS.map(([name, pocket, price, desc, , extra], i) => ({
  id: id(`ITEM_${key(name)}`),
  sourceIndex: i + 1,
  name,
  plural: text(`Text_ItemPlural_${key(name)}`, `${name}s`),
  description: text(`Text_ItemDesc_${key(name)}`, desc),
  icon: id(`sprites/items/${key(name).toLowerCase()}.png`),
  pocket,
  price,
  holdEffect: 'NONE',
  holdParam: 0,
  pluckEffect: 0,
  fling: { effect: 0, power: 0 },
  preventToss: false,
  canRegister: false,
  battlePocket: 0,
  fieldUse: 0,
  battleUse: 0,
  ...extra,
}));
export const itemIcons = ITEMS.map(([name, , , , colour]) => ({ path: `sprites/items/${key(name).toLowerCase()}.png`, colour, orb: name.endsWith('Orb') }));

export const marts = [{ id: id('MART_COMMON'), items: ['ITEM_CAPTURE_ORB', 'ITEM_TONIC', 'ITEM_CALM_SPRAY'].map((i) => ({ item: id(i), minBadges: 0 })) }];

export const pockets = [
  { name: 'items', size: 20, max: 999, sorted: false },
  { name: 'medicine', size: 10, max: 999, sorted: false },
  { name: 'balls', size: 5, max: 999, sorted: false },
  { name: 'tmhms', size: 10, max: 99, sorted: true },
  { name: 'berries', size: 10, max: 999, sorted: true },
  { name: 'mail', size: 5, max: 999, sorted: false },
  { name: 'battle_items', size: 5, max: 999, sorted: false },
  { name: 'key_items', size: 10, max: 999, sorted: false },
];

export const boxNameTexts = [1, 2, 3, 4].map((n) => ({ id: id(`Text_Box${n}`), text: `BOX ${n}` }));

/** A trainer's party with the DS PID derivation (core `trainerMonValues`; the class numbers are our own). */
export function trainerParty(trainer: number, trainerClass: number, female: boolean, mons: { species: string; level: number; moves?: string[] }[]) {
  return mons.map((m) => {
    const sp = species.find((s) => s.id === id(m.species));
    if (!sp) throw new Error(`demo trainer: unknown ${m.species}`);
    const { pid, otId, ivs } = trainerMonValues({ ivScale: 0, level: m.level, species: sp.sourceIndex, trainer, trainerClass, pidGender: female ? PID_GENDER_FEMALE : PID_GENDER_MALE });
    return { species: id(m.species), level: m.level, ivs, pid, otId, ...(m.moves ? { moves: m.moves.map((x) => id(`MOVE_${x}`)) } : {}), ballSeal: 0 };
  });
}

/** The wild tables: 12 land slots (the DS's odds, 20/20/10/10/10/10/5/5/4/4/1/1 %), with night replacements. */
const slots = (...rows: [string, number, number][]) => rows.map(([s, minLevel, maxLevel]) => ({ species: id(`SPECIES_${s}`), minLevel, maxLevel }));
const table = (sourceIndex: number, name: string, landRate: number, land: ReturnType<typeof slots>, night: [number, string][]) => ({
  id: id(name),
  sourceIndex,
  landRate,
  land,
  surfRate: 0,
  surf: [],
  oldRod: { rate: 0, slots: [] },
  goodRod: { rate: 0, slots: [] },
  superRod: { rate: 0, slots: [] },
  variants: { night: night.map(([slot, s]) => ({ slot, species: id(`SPECIES_${s}`) })) },
});
export const encounters = [
  // Windmeadow Path: Skylets and Burrowbits; after dark Glimmits take two of the common slots.
  table(1, 'ENC_ROUTE', 22, slots(['SKYLET', 3, 4], ['BURROWBIT', 3, 4], ['SKYLET', 4, 4], ['BURROWBIT', 4, 5], ['SKYLET', 3, 3], ['BURROWBIT', 3, 3], ['SKYLET', 5, 5], ['BURROWBIT', 5, 5], ['SKYLET', 4, 5], ['BURROWBIT', 4, 5], ['SKYLET', 6, 6], ['BURROWBIT', 6, 6]), [[0, 'GLIMMIT'], [2, 'GLIMMIT'], [6, 'GLIMMIT']]),
  // The grove: Burrowbits and wild Mosslets; Glimmits gather there at night.
  table(2, 'ENC_GROVE', 18, slots(['BURROWBIT', 5, 6], ['MOSSLET', 5, 5], ['BURROWBIT', 6, 6], ['SKYLET', 5, 6], ['MOSSLET', 6, 6], ['BURROWBIT', 5, 5], ['GLIMMIT', 6, 6], ['SKYLET', 6, 6], ['MOSSLET', 7, 7], ['BURROWBIT', 7, 7], ['GLIMMIT', 7, 7], ['MOSSLET', 8, 8]), [[0, 'GLIMMIT'], [1, 'GLIMMIT'], [3, 'GLIMMIT']]),
];
