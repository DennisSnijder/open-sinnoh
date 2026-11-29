/**
 * The Fogbound Valley expansion (packs/fogbound-valley), headless (OPENSINNOH_NDS_ROM): its records check clean
 * against the imported base and its text fits the DS message box; the valley's objects stand on reachable tiles of
 * the ROM chunk; on Route 210 north the elder only hints before the Celestic Town story is over; after it the
 * quest plays from his tale to the Dragonite (its static encounter: level, set moves, held item, battle music; the
 * following Pokémon starting at the roar) and the reward, the valley's music turns calm, its progress survives a
 * save and a reload, and the valley keeps its state when the player leaves and comes back.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { readPackFolder, type Id, type PackData, type ReplayLine } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { checkReferences, createGame, gameDriver, loadGamePacks, PackMismatchError, runReplay } from '@opensinnoh/game';
import { layoutMessage, measureWith, overflow } from '../../packages/text/src/layout.ts';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { HGSS_STAND_IN } from '../hgss-stand-in.ts';
import { romSlice } from '../rom.ts';

const romPath = process.env.OPENSINNOH_NDS_ROM;
const MOD = 'fogbound-valley';
const VALLEY = `${MOD}:FOGBOUND_VALLEY`;
const ROUTE = 'platinum:MAP_HEADER_ROUTE_210_NORTH';
const QUEST = `${MOD}:VAR_FOGBOUND_QUEST`;

type Dir = 'up' | 'down' | 'left' | 'right';
/** Straight walks, each to the tile it ends on: press, wait for the last step to start, release, settle. */
const walk = (...legs: [Dir, number, number][]) => legs.map(([d, x, z]) => `+0 press ${d}\nuntil position ${x} ${z} 300\n+0 release ${d}\nuntil idle 300`).join('\n');
/** Talk to (or read) what the player faces: A, then the first message. */
const talk = '+1 press a\n+1 release a\nuntil message';

/** Read the stones in the tale's order: Dusk (west, from (16,17)), then Noon (north). */
const READ_DUSK = `${walk(['left', 12, 17], ['up', 12, 14], ['left', 11, 14])}
${talk}
+0 assert text ${MOD}:Text_StoneDuskTitle 0
advance text
until idle
+0 assert var ${QUEST} 3`;
const READ_NOON = `${walk(['right', 16, 14], ['up', 16, 11])}
${talk}
+0 assert text ${MOD}:Text_StoneNoonTitle 0
advance text
until idle
+0 assert var ${QUEST} 4`;

/** The elder's first talk: his tale, yes, the warp in, the arrival and Corwin. */
const ENTER = `warp ${ROUTE} 548 525 left
until idle
${talk}
+0 assert text ${MOD}:Text_ElderLegend 0
advance message
until yesno
+0 assert text ${MOD}:Text_ElderAsk 0
+1 press a
+1 release a
until message
+0 assert text ${MOD}:Text_CompassLend 0
advance message
+0 assert flag ${MOD}:FLAG_HAS_COMPASS true
until message
+0 assert map ${VALLEY}
+0 assert position ${VALLEY} 16 20
+0 assert text ${MOD}:Text_ArriveDay 0
advance message
until message
+0 assert text ${MOD}:Text_CorwinFound 0
advance message
until idle
+0 assert var ${QUEST} 2`;

describe.skipIf(!romPath)('Fogbound Valley expansion (OPENSINNOH_NDS_ROM)', () => {
  let base: PackData;
  const modDir = join(import.meta.dirname, `../../packs/${MOD}`);
  const mod = readPackFolder((p) => (existsSync(join(modDir, p)) ? readFileSync(join(modDir, p), 'utf8') : undefined), `packs/${MOD}`);
  beforeAll(() => {
    ({ pack: base } = romSlice());
  }, 60_000);

  const play = async (replay: string, beforeLine?: (g: ReturnType<typeof createGame>, line: ReplayLine) => void) => {
    const g = createGame({ packs: [base, HGSS_STAND_IN, mod], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    const result = await runReplay(gameDriver(g), replay, { registries: g.registries, seed: 1, ...(beforeLine ? { beforeLine: (line: ReplayLine) => void beforeLine(g, line) } : {}) });
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.roundTrip).toBe('identical');
    return g;
  };
  /** The game's save once the field is idle (the elder turns about). */
  const saved = (g: ReturnType<typeof createGame>) => {
    for (let i = 0; i < 300 && !g.canSave(); i++) g.advance(1);
    return g.save();
  };

  it('checks clean against the base: every ref of its records and labels resolves', () => {
    const game = loadGamePacks([base, HGSS_STAND_IN, mod]);
    expect(game.loaded.order.map((p) => p.id)).toEqual(['platinum', 'hgss', MOD]);
    expect(game.loaded.overrides).toEqual([]);
    // The base's own diagnostics (unreachable ROM labels) are not the expansion's.
    expect(checkReferences(game).filter((d) => `${d.location} ${d.message}`.includes(`${MOD}:`))).toEqual([]);
  });

  it('every line of its text fits the message box in the ROM font, a 7-letter name included', () => {
    const { registries } = loadGamePacks([base, HGSS_STAND_IN, mod]);
    const font = registries.fonts.get('platinum:FONT_MESSAGE' as Id)!;
    const glyph = new Map([...font.chars].map((c, i) => [c, { index: i, width: font.widths[i]! }]));
    const measure = measureWith({ cellWidth: font.cellWidth, glyph });
    const texts = (mod.registries.texts ?? []) as { id: Id; text: string }[];
    expect(texts.length).toBeGreaterThan(30);
    expect(texts.flatMap((t) => overflow(layoutMessage(t.text, ['WWWWWWW'], measure)).map((o) => `${t.id}: ${o}`))).toEqual([]);
  });

  it('places every valley object on a walkable tile, reachable from the south mouth, the stones each read from beside', () => {
    const { registries } = loadGamePacks([base, HGSS_STAND_IN, mod]);
    const zone = registries.zones.get(VALLEY as Id)!;
    const chunk = registries.chunks.get(registries.matrices.get(zone.matrix)!.chunks[0]!)!;
    // The Dragonite (6) stands on the pond's bg event only from its descent on: it blocks nothing on the way there.
    const dragonite = zone.events.objects.find((o) => o.localId === 6)!;
    expect([dragonite.x, dragonite.z]).toEqual([zone.events.bgs[0]!.x, zone.events.bgs[0]!.z]);
    const objects = new Set(zone.events.objects.filter((o) => o !== dragonite).map((o) => `${o.x},${o.z}`));
    const walkable = (x: number, z: number) => x >= 0 && z >= 0 && x < 32 && z < 32 && (chunk.tiles[x + z * 32]! & 0x8000) === 0;
    for (const o of zone.events.objects) expect(walkable(o.x, o.z), `object ${o.localId}`).toBe(true);
    const seen = new Set(['16,20']);
    for (const queue = [[16, 20]]; queue.length; ) {
      const [x, z] = queue.shift()!;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = `${x! + dx!},${z! + dz!}`;
        if (seen.has(k) || objects.has(k) || !walkable(x! + dx!, z! + dz!)) continue;
        seen.add(k);
        queue.push([x! + dx!, z! + dz!]);
      }
    }
    const beside = (x: number, z: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => seen.has(`${x + dx!},${z + dz!}`));
    for (const o of zone.events.objects) expect(beside(o.x, o.z), `object ${o.localId} has a free tile beside it`).toBe(true);
    for (const b of zone.events.bgs) expect(seen.has(`${b.x},${b.z}`)).toBe(true);
    for (const c of zone.events.coords) expect(seen.has(`${c.x},${c.z}`)).toBe(true);
    // Corwin's walk to the player and back (13,16) → (16,16) → (16,19).
    for (const [x, z] of [[14, 16], [15, 16], [16, 16], [16, 17], [16, 18], [16, 19]]) expect(seen.has(`${x},${z}`), `${x},${z}`).toBe(true);
    // A sensible size: the glade is the whole map.
    expect(seen.size).toBeGreaterThan(60);
  });

  it('before the Celestic Town story is over the elder only hints', async () => {
    const g = await play(`
warp ${ROUTE} 548 525 left
until idle
${talk}
+0 assert text ${MOD}:Text_ElderNotYet 0
advance message
until idle
+0 assert map ${ROUTE}
+0 assert position ${ROUTE} 548 525
`);
    expect(g.state.player.zone).toBe(ROUTE);
    expect(g.state.vars[QUEST as Id]).toBeUndefined();
    // Saved beside the elder, the save loads without the expansion (nothing in it is the expansion's): the elder's
    // saved place goes with it. And back with it on, the save takes it again.
    const save = saved(g);
    expect(save.state.objects.some((o) => o.localId === 100)).toBe(true);
    const vanilla = createGame({ packs: [base], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    expect(vanilla.load(structuredClone(save))).toMatchObject({ removed: [`${MOD}@${mod.manifest.version}`] });
    expect(vanilla.state.objects.some((o) => o.localId === 100)).toBe(false);
    const again = createGame({ packs: [base, HGSS_STAND_IN, mod], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    expect(again.load(saved(vanilla))).toMatchObject({ added: [`${MOD}@${mod.manifest.version}`] });
  });

  it('the quest: the tale, Corwin, the stones in order, the dragon (run, then caught), the mist lifts, the reward', async () => {
    /** The music of each battle, when the replay's first battle action runs in it. */
    const battleMusic: (Id | null)[] = [];
    const g = await play(
      `
set var platinum:VAR_CELESTIC_TOWN_STATE 2
party 0 platinum:SPECIES_INFERNAPE 70 platinum:MOVE_FLAMETHROWER platinum:MOVE_CLOSE_COMBAT
give item platinum:ITEM_MASTER_BALL 1
${ENTER}
${walk(['up', 16, 13], ['right', 20, 13])}
${talk}
+0 assert text ${MOD}:Text_StoneDawnTitle 0
advance message
until idle
+0 assert var ${QUEST} 2
${walk(['left', 16, 13], ['down', 16, 17])}
${READ_DUSK}
${talk}
+0 assert text ${MOD}:Text_StoneDuskTitle 0
advance message
until idle
+0 reload
+0 assert var ${QUEST} 3
${READ_NOON}
${walk(['down', 16, 13], ['right', 20, 13])}
${talk}
+0 assert text ${MOD}:Text_StoneDawnTitle 0
advance message
until message
+0 assert text ${MOD}:Text_Roar 0
+0 assert state partyFollower.facing "left"
advance message
until message
+0 assert text ${MOD}:Text_CorwinLook 0
advance message
until message
+0 assert text ${MOD}:Text_GruntFlee 0
advance message
until message
+0 assert text ${MOD}:Text_DragonDescends 0
+0 assert var ${QUEST} 5
+0 assert flag ${MOD}:FLAG_HIDE_GRUNT true
advance message
until battle
+0 battle run
until message
+0 assert text ${MOD}:Text_DragoniteWaits 0
advance message
until idle
+0 assert battle scripted platinum:SPECIES_DRAGONITE fled
+0 assert var ${QUEST} 5
+0 assert flag ${MOD}:FLAG_HIDE_DRAGONITE false
${walk(['down', 20, 15], ['left', 17, 15])}
${talk}
+0 assert text ${MOD}:Text_PondMist 0
advance message
until message
+0 assert text ${MOD}:Text_DragonDescends 0
advance message
until battle
battle catch platinum:ITEM_MASTER_BALL 20000
until message
+0 assert text ${MOD}:Text_MistLifts 0
advance text
until idle
+0 assert var ${QUEST} 6
+0 assert state weather "platinum:OVERWORLD_WEATHER_CLEAR"
+0 assert party 1 platinum:SPECIES_DRAGONITE
+0 press down
until state player.zone "${ROUTE}"
+0 release down
until idle
+0 assert position ${ROUTE} 548 525
+0 press left
+2 release left
until idle
${talk}
+0 assert text ${MOD}:Text_ElderThanks 0
advance message
until yesno
+0 assert text ${MOD}:Text_ElderVisit 0
+1 press a
+1 release a
until idle
+0 assert var ${QUEST} 7
+0 assert flag ${MOD}:FLAG_HAS_COMPASS false
+0 assert map ${VALLEY}
+0 assert state weather "platinum:OVERWORLD_WEATHER_CLEAR"
+0 assert flag ${MOD}:FLAG_VALLEY_CALM true
+0 assert flag ${MOD}:FLAG_HIDE_DRAGONITE true
`,
      (g, line) => {
        if ((line.action.type === 'battle' || line.action.type === 'battle-catch') && g.state.party.length === 1) battleMusic.push(g.sound.currentBgm());
      },
    );
    // The Dragonite's battle music is its static encounter's (the legendary theme), the first time and after the run
    // (in both of the replay's runs).
    expect(battleMusic).toEqual(Array(4).fill('platinum:SEQ_BA_SECRET2'));
    // The valley's calm music now, day and night (its altMusic, by the flag the battle's end sets).
    g.advance(120);
    expect(g.sound.fieldBgm(VALLEY as Id)).toBe('platinum:SEQ_D_LAKE');
    expect(g.sound.currentBgm()).toBe('platinum:SEQ_D_LAKE');
    // The valley after the tale: clear skies, Corwin and the Grunt gone, the stones still there.
    // (256: the following Pokémon, the Infernape.)
    expect(g.world.view().actors.map((a) => a.localId).sort((a, b) => a - b)).toEqual([3, 4, 5, 255, 256]);
    expect(Object.values(g.state.bag).flat().filter((slot) => slot.item === 'platinum:ITEM_DRACO_PLATE')).toEqual([{ item: 'platinum:ITEM_DRACO_PLATE', count: 1 }]);
    const dragonite = g.state.party[1]!;
    expect(dragonite.level).toBe(50);
    // The static encounter's set moves and held item (caught at once: the Lum Berry is still held).
    expect(dragonite.moves).toEqual(['platinum:MOVE_DRAGON_RUSH', 'platinum:MOVE_AQUA_TAIL', 'platinum:MOVE_THUNDER_PUNCH', 'platinum:MOVE_ROOST']);
    expect(dragonite.heldItem).toBe('platinum:ITEM_LUM_BERRY');
    expect(g.state.flags[`${MOD}:FLAG_HIDE_CORWIN_ROUTE_210` as Id]).toBe(false);
    // In the valley the save still uses the expansion (where the player stands, the caught Dragonite's met zone):
    // it does not load without it.
    const vanilla = createGame({ packs: [base], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    const save = saved(g);
    expect(() => vanilla.load(structuredClone(save))).toThrow(PackMismatchError);
    expect(() => vanilla.load(structuredClone(save))).toThrow(/the save still uses fogbound-valley$/);
  }, 120_000);

  it('just out of the valley, the save loads without the expansion: the previous zone becomes Route 210', async () => {
    const g = await play(`
set var platinum:VAR_CELESTIC_TOWN_STATE 2
party 0 platinum:SPECIES_GARCHOMP 70 platinum:MOVE_DRAGON_CLAW platinum:MOVE_EARTHQUAKE
${ENTER}
+0 press down
until state player.zone "${ROUTE}"
+0 release down
until idle
`);
    const save = saved(g);
    expect(save.state.previousZone).toBe(VALLEY);
    const vanilla = createGame({ packs: [base], createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
    expect(vanilla.load(structuredClone(save))).toMatchObject({ removed: [`${MOD}@${mod.manifest.version}`] });
    expect([vanilla.state.player.zone, vanilla.state.previousZone]).toEqual([ROUTE, ROUTE]);
  }, 120_000);

  it('the optional Grunt: battled and gone for good; leaving mid-quest keeps the valley as it was', async () => {
    const g = await play(`
set var platinum:VAR_CELESTIC_TOWN_STATE 2
party 0 platinum:SPECIES_GARCHOMP 70 platinum:MOVE_DRAGON_CLAW platinum:MOVE_EARTHQUAKE
${ENTER}
${walk(['up', 16, 12], ['right', 19, 12])}
+0 press up
+2 release up
until idle
${talk}
+0 assert text ${MOD}:Text_GruntIntro 0
advance message
until yesno
+1 press a
+1 release a
until battle
battle auto 20000
until message
+0 assert text ${MOD}:Text_GruntAfter 0
advance message
until idle
+0 assert battle trainer ${MOD}:TRAINER_GALACTIC_GRUNT_FOGBOUND_VALLEY won
+0 assert flag ${MOD}:FLAG_HIDE_GRUNT true
${walk(['left', 16, 12], ['down', 16, 17])}
${READ_DUSK}
${walk(['right', 12, 14], ['down', 12, 17], ['right', 17, 17])}
+0 press down
until state player.zone "${ROUTE}"
+0 release down
until idle
+0 press left
+2 release left
until idle
${talk}
+0 assert text ${MOD}:Text_ElderStones 0
advance message
until yesno
+0 assert text ${MOD}:Text_ElderAgain 0
+1 press a
+1 release a
until idle
+0 assert map ${VALLEY}
+0 assert var ${QUEST} 3
+0 assert state weather "platinum:OVERWORLD_WEATHER_FOG"
+0 assert facing 1 right
`);
    const objects = g.world.view().actors.map((a) => a.localId);
    expect(objects).toContain(1);
    expect(objects).not.toContain(2);
  }, 120_000);
});
