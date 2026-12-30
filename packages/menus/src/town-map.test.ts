/**
 * The Town Map's fly targets and its cursor (decomp applications/town_map), on the fixture with a made-up 30×30 main
 * matrix: Town at (4, 23)–(5, 24) (a 2×2 city), Route West at (6, 23), Terrain at (9, 23); the fly locations Town
 * (unlocked) and Terrain (locked), and a League-like location on one cell of Route West's zone.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, readPackFolder, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, type AppHost, type GameState, type InputFrame, type Matrix, type Registries, type TownMap, type TownMapView } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { menuContext } from './context.ts';
import { AppStack, type Step } from './stack.ts';
import { cellPosition, flyLocationAt, foundHidden, locationCell, namedCell, routeDots, startCell, townMapScreen, unlockedLocations } from './town-map.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const pack = readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture');
const loaded = loadGamePacks([pack]);
const id = (s: string) => `fixture:${s}` as Id;
const TOWN = id('TOWN');
const ROUTE = id('ROUTE_W');
const TERRAIN = id('TERRAIN');
const [FLAG_TOWN, FLAG_TERRAIN, FLAG_LEAGUE] = [...loaded.registries.flags.keys()];

const [PROMPT, AREA, LANDMARK] = [...loaded.registries.texts.values()].filter((t) => !t.text.includes('{'));

const matrix: Matrix = { id: id('MATRIX_MAIN'), width: 30, height: 30, chunks: Array<null>(900).fill(null), zones: Array<Id | null>(900).fill(null) };
for (const [x, z, zone] of [[4, 23, TOWN], [5, 23, TOWN], [4, 24, TOWN], [5, 24, TOWN], [6, 23, ROUTE], [6, 22, ROUTE], [9, 23, TERRAIN]] as const) matrix.zones![x + z * 30] = zone;
const sheet = [...loaded.registries.ui2d.keys()][0]!;
const map: TownMap = {
  screen: sheet,
  cursor: sheet,
  player: { male: sheet, female: sheet },
  blocks: [sheet, sheet, sheet, sheet, sheet],
  matrix: matrix.id,
  everywhere: id('ROOM'),
  names: [{ x: 7, z: 23, zone: id('GROTTO') }],
  cells: [
    { x: 4, z: 23, hidden: 0, sign: { kind: 'map', picture: 1 }, area: { text: AREA!.id } },
    { x: 5, z: 24, hidden: 0, sign: { kind: 'map', picture: 1 }, area: { text: AREA!.id }, landmark: { text: LANDMARK!.id, flag: FLAG_LEAGUE! } },
    { x: 6, z: 23, hidden: 0, sign: { kind: 'arrow', picture: 3 } },
    { x: 6, z: 22, hidden: 0, sign: { kind: 'arrow', picture: 3 } },
    { x: 7, z: 23, hidden: 0, sign: { kind: 'landmark' }, landmark: { text: LANDMARK!.id } },
    { x: 8, z: 23, hidden: 2, sign: { kind: 'landmark' } },
    { x: 9, z: 23, hidden: 0, sign: { kind: 'arrow', picture: 0 } },
  ],
  signs: { map: sheet, arrow: sheet, landmark: sheet, pictures: { map: sheet, arrow: sheet } },
  dot: sheet,
  noArrow: { patch: sheet, x: 128, y: 168 },
  hidden: [{ var: id('VAR_SCENE'), value: 7, patch: sheet, x: 0, y: 0 }, { var: id('VAR_ROOM_INTRO'), value: 3, patch: sheet, x: 8, y: 8 }],
  flyToWhere: PROMPT!.id,
  locations: [
    { zone: TOWN, flag: FLAG_TOWN!, shape: 2, palette: 1, sprite: [4 * 7 + 3, 23 * 7 + 3], spawn: 1 },
    { zone: TERRAIN, flag: FLAG_TERRAIN!, shape: 0, palette: 0, sprite: [9 * 7, 23 * 7], spawn: 2 },
    { zone: ROUTE, flag: FLAG_LEAGUE!, shape: 6, palette: 1, sprite: [6 * 7, 22 * 7], cell: [6, 22], spawn: 3 },
  ],
};
const record = [...loaded.registries.newGame.values()][0]!;
/** Route West lies on the main matrix (a way in recorded there counts). */
const zones = new Map([...loaded.registries.zones].map(([zone, z]) => [zone, zone === ROUTE ? { ...z, matrix: matrix.id } : z]));
const registries: Registries = { ...loaded.registries, zones, matrices: new Map([...loaded.registries.matrices, [matrix.id, matrix]]), newGame: new Map([[record.id, { ...record, townMap: map }]]) };

function fresh(): GameState {
  const s = newGameState(record, registries, loaded.loaded.order, 1);
  s.player = { zone: TERRAIN, x: 0, z: 0, y: 0, facing: 'down' };
  return s;
}

/** A mod's own place, off the map. */
const ISLE = 'isle:SHORE' as Id;
const withIsle: Registries = { ...registries, zones: new Map([...registries.zones, [ISLE, { ...registries.zones.get(TERRAIN)!, id: ISLE }]]) };
/** The player there, last on the map on Terrain's cell. */
function onIsle(): GameState {
  const s = fresh();
  s.player.zone = ISLE;
  const last = { x: 9, z: 23, facing: 'down' as const };
  s.mapHistory = { cells: [{ ...last, x: 6 }, last], current: last };
  return s;
}

describe('the fly targets (sFlyLocations, sTownMapFlyLocationUnlockFlags)', () => {
  it('a location is selectable once its first-arrival flag is set', () => {
    const s = fresh();
    expect(unlockedLocations(registries, s, map)).toEqual([false, false, false]);
    s.flags[FLAG_TOWN!] = true;
    expect(unlockedLocations(registries, s, map)).toEqual([true, false, false]);
  });

  it("TownMap_GetFlyLocationAtPos: any cell of the location's zone, a special location only on its own cell", () => {
    expect(flyLocationAt(map, TOWN, 4, 23)).toBe(0);
    expect(flyLocationAt(map, TOWN, 5, 24)).toBe(0);
    expect(flyLocationAt(map, TERRAIN, 9, 23)).toBe(1);
    expect(flyLocationAt(map, ROUTE, 6, 22)).toBe(2);
    expect(flyLocationAt(map, ROUTE, 6, 23)).toBeNull();
    expect(flyLocationAt(map, null, 1, 1)).toBeNull();
    expect(locationCell(map, 0)).toEqual([4, 23]);
    expect(locationCell(map, 2)).toEqual([6, 22]);
  });

  it('names show on tmap_block cells, a hidden one only once its place is found', () => {
    const s = fresh();
    expect(foundHidden(registries, s, map)).toBe(0);
    expect(namedCell(map, 0, 8, 23)).toBeNull();
    s.vars[id('VAR_ROOM_INTRO')] = 3;
    expect(foundHidden(registries, s, map)).toBe(2);
    expect(namedCell(map, 2, 8, 23)).toMatchObject({ x: 8, z: 23 });
    expect(namedCell(map, 0, 3, 3)).toBeNull();
  });

  it("the cursor starts on the player's cell on the main matrix, else the exit location, else (3, 27)", () => {
    const s = fresh();
    expect(startCell(registries, s, map)).toEqual([3, 27]);
    s.escapeLocation = { zone: ROUTE, x: 6 * 32 + 5, z: 22 * 32 + 31, facing: 'down' };
    expect(startCell(registries, s, map)).toEqual([6, 22]);
    // Inside from another map (Johto's, a mod's own): its tiles are none of this map's.
    s.escapeLocation = { ...s.escapeLocation, zone: TOWN };
    expect(startCell(registries, s, map)).toEqual([3, 27]);
    expect(cellPosition(6, 22)).toEqual({ x: 67, y: 120 });
  });

  it('in a place that is not on the map, it starts where the player was last on it', () => {
    const s = onIsle();
    expect(startCell(withIsle, s, map)).toEqual([9, 23]);
    s.mapHistory.cells = [];
    expect(startCell(withIsle, s, map)).toEqual([3, 27]);
    // A mod's own house on the map: its door is the place.
    s.escapeLocation = { zone: ROUTE, x: 6 * 32 + 5, z: 22 * 32 + 31, facing: 'down' };
    expect(startCell(withIsle, s, map)).toEqual([6, 22]);
  });
});

describe('the Town Map screen (TOWN_MAP_MODE_FLY)', () => {
  const host = (objective = DEFAULT_DEVICE_OPTIONS.objective): AppHost => {
    const options = { ...DEFAULT_DEVICE_OPTIONS, objective };
    return { options: () => options, setOption: () => {}, save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
  };
  const open = (s: GameState, reg = registries, objective = DEFAULT_DEVICE_OPTIONS.objective, mode: TownMapView['mode'] = 'fly') => {
    const picked: (number | 'cancel')[] = [];
    const ctx = menuContext({ registries: reg, state: s, log: { stub: () => {} }, host: host(objective) });
    const pick = (i: number): Step => (picked.push(i), { close: { app: 'start-menu' } });
    const app = new AppStack(townMapScreen(ctx, pick, () => (picked.push('cancel'), 'pop'), mode), { app: 'start-menu' });
    return { app, picked, view: () => app.view() as TownMapView };
  };
  const frame = (f: Partial<InputFrame> = {}): InputFrame => ({ held: [], pressed: [], touch: null, ...f });
  const run = (app: AppStack, n: number, f: Partial<InputFrame> = {}) => {
    let r = null;
    for (let i = 0; i < n; i++) r = app.step(frame(f)) ?? r;
    return r;
  };
  /** The player on Terrain's cell (9, 23). */
  const atTerrain = () => {
    const s = fresh();
    s.escapeLocation = { zone: ROUTE, x: 9 * 32 + 16, z: 23 * 32 + 16, facing: 'down' };
    s.flags[FLAG_TOWN!] = true;
    return s;
  };

  it('shows the player where they are, and nowhere when that is not on the map', () => {
    expect(open(atTerrain()).view().player).toMatchObject(cellPosition(9, 23));
    const { player, cursor } = open(onIsle(), withIsle).view();
    expect({ player, cursor }).toEqual({ player: null, cursor: cellPosition(9, 23) });
  });

  it('opens black, wipes in, then shows the player, the cursor, the blocks and the name', () => {
    const { app, view } = open(atTerrain());
    expect(view()).toMatchObject({ app: 'town-map', fade: 16, cursor: cellPosition(9, 23), player: cellPosition(9, 23), name: registries.zones.get(TERRAIN)!.name });
    run(app, 5 + 6);
    expect(view().fade).toBe(0);
    // Locked Terrain shows palette 5 (blue), unlocked Town 7 (red); the locked one-cell location is not drawn.
    expect(view().blocks.map((b) => [b.location, b.palette, b.unlocked])).toEqual([[0, 7, true], [1, 5, false]]);
  });

  it('a held d-pad moves the cursor a cell every three frames, within the bounds; the name follows', () => {
    const { app, view } = open(atTerrain());
    run(app, 11);
    run(app, 1, { held: ['left'], pressed: ['left'] });
    expect(view().cursor).toEqual(cellPosition(8, 23));
    run(app, 2, { held: ['left'] });
    expect(view().cursor).toEqual(cellPosition(8, 23));
    run(app, 1, { held: ['left'] });
    expect(view().cursor).toEqual(cellPosition(7, 23));
    expect(view().name).toBe(registries.zones.get(id('GROTTO'))!.name);
    run(app, 3, { held: ['left'] });
    expect(view().cursor).toEqual(cellPosition(6, 23));
    expect(view().name).toBe(registries.zones.get(ROUTE)!.name);
    run(app, 60, { held: ['up', 'left'] });
    expect(view().cursor).toEqual(cellPosition(1, 6));
  });

  it("tells of the place under the cursor: its signpost and descriptions, the landmark's once its flag is set", () => {
    const s = atTerrain();
    const { app, view } = open(s);
    const route = registries.zones.get(ROUTE)!.name;
    const town = registries.zones.get(TOWN)!.name;
    expect(view().details).toEqual({ sign: { kind: 'arrow', picture: 0 }, name: registries.zones.get(TERRAIN)!.name, area: null, landmark: null });
    run(app, 11);
    // They change once the d-pad is let go: on a tap the old place's stay until then, a held one clears them as it moves on.
    run(app, 1, { held: ['left'], pressed: ['left'] });
    run(app, 2, { held: ['left'] });
    expect(view().details).toMatchObject({ sign: { picture: 0 } });
    run(app, 6, { held: ['left'] });
    expect(view()).toMatchObject({ name: route, details: null });
    run(app, 3);
    expect(view().details).toEqual({ sign: { kind: 'arrow', picture: 3 }, name: route, area: null, landmark: null });
    run(app, 3, { held: ['left', 'down'] });
    run(app, 3);
    expect(view()).toMatchObject({ cursor: cellPosition(5, 24), details: { sign: { kind: 'map', picture: 1 }, name: town, area: AREA!.text, landmark: null } });
    s.flags[FLAG_LEAGUE!] = true;
    run(app, 3, { held: ['down'] });
    run(app, 3);
    // No cell of the map's data: nothing to tell.
    expect(view().details).toBeNull();
    run(app, 3, { held: ['up'] });
    run(app, 3);
    expect(view().details).toMatchObject({ area: AREA!.text, landmark: LANDMARK!.text });
  });

  it('shows the recent route a dot at a time, the oldest first, without its newest cell and the player’s; none on a wall', () => {
    const s = atTerrain();
    const at = (x: number, z: number) => ({ x, z });
    s.mapHistory = { cells: [at(4, 24), at(4, 23), at(9, 23), at(6, 23), at(4, 23), at(8, 23)], current: at(8, 23) };
    expect(routeDots(s, 9, 23)).toEqual([at(4, 24), at(6, 23), at(4, 23)]);
    const { app, view } = open(s, registries, undefined, 'item');
    expect(view()).toMatchObject({ mode: 'item', prompt: '', dot: cellPosition(4, 24) });
    run(app, 26);
    expect(view().dot).toEqual(cellPosition(6, 23));
    run(app, 26);
    expect(view().dot).toEqual(cellPosition(4, 23));
    run(app, 26);
    expect(view().dot).toEqual(cellPosition(4, 24));
    expect(open(s, registries, undefined, 'wall').view()).toMatchObject({ mode: 'wall', details: null, dot: null, name: registries.zones.get(TERRAIN)!.name });
    expect(open(atTerrain()).view().dot).toBeNull();
  });

  it('A on a locked location does nothing; on an unlocked one it wipes out and picks it; B cancels', () => {
    const { app, view, picked } = open(atTerrain());
    run(app, 11);
    run(app, 1, { pressed: ['a'] });
    expect(view().fade).toBe(0);
    for (let i = 0; i < 5; i++) run(app, 3, { held: ['left'] });
    run(app, 1);
    expect(view().cursor).toEqual(cellPosition(4, 23));
    // The hovered block blinks (palette 8 + its colour) once the d-pad is let go.
    expect(view().blocks[0]!.palette).toBe(9);
    run(app, 16);
    expect(view().blocks[0]!.palette).toBe(7);
    expect(run(app, 1, { pressed: ['a'] })).toBeNull();
    expect(picked).toEqual([]);
    expect(run(app, 8)).toEqual({ app: 'start-menu' });
    expect(picked).toEqual([0]);
    const b = open(atTerrain());
    run(b.app, 11);
    run(b.app, 1, { pressed: ['b'] });
    run(b.app, 8);
    expect(b.picked).toEqual(['cancel']);
  });

  it('a tap on an unlocked block moves the cursor there and picks it; locked ones ignore taps', () => {
    const { app, view, picked } = open(atTerrain());
    run(app, 11);
    run(app, 1, { tap: 'town:1' });
    expect(view().fade).toBe(0);
    run(app, 1, { tap: 'town:0' });
    expect(view().cursor).toEqual(cellPosition(4, 23));
    run(app, 8);
    expect(picked).toEqual([0]);
  });

  it('marks the objective’s destination, even a locked block the DS hides, blinking at half the hover’s speed', () => {
    const title = [...registries.texts.keys()][0]!;
    const objectives = { title, explore: title, steps: [{ text: title, done: [{ kind: 'badge' as const, badge: id('BADGE_NONE') }], to: ROUTE }] };
    const withObjective: Registries = { ...registries, newGame: new Map([[record.id, { ...record, townMap: map, objectives }]]) };
    const marked = (v: TownMapView) => v.blocks.filter((b) => b.objective).map((b) => [b.location, b.palette]);
    const { app, view } = open(atTerrain(), withObjective, 0);
    expect(marked(view())).toEqual([[2, 9]]);
    run(app, 32);
    expect(marked(view())).toEqual([[2, 6]]);
    run(app, 32);
    expect(marked(view())).toEqual([[2, 9]]);
    // The option off: no mark, and the locked one-cell block stays hidden.
    expect(open(atTerrain(), withObjective, 1).view().blocks.map((b) => b.location)).toEqual([0, 1]);
  });
});
