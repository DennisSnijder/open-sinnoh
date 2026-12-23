/**
 * The Fogbound Valley expansion (packs/fogbound-valley), headless (OPENSINNOH_NDS_ROM): its records check clean
 * against the imported base and its text fits the DS message box; every zone's objects, finds, carvings and exits sit
 * on reachable tiles of its ROM chunks; on Route 210 north the elder only hints before the Celestic Town story is
 * over; after it the whole quest plays on foot, with save round trips on the way: the tale and the Mist Compass, the
 * Mistward Path's lost notebook, the Echo Hollow's three carvings and its Dragon Tamer, the Fogwood's true path (a
 * wrong turn first, a find in the third clearing) and Corwin, the glade's stones out of order and then in the tale's
 * order, the dragon's flight, Mistmere's jetty and the Dragonite (its static encounter: level, set moves, held item,
 * battle music; the following Pokémon starting; a run, then caught), the mist lifting, the trail home and the reward.
 * The optional Grunt and Ace Trainer, leaving mid-quest, and the save rules (out of the expansion, inside it, a save
 * of the expansion's previous version) have their own cases.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { readPackFolder, type Id, type PackData, type ReplayLine } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { checkReferences, createGame, gameDriver, loadGamePacks, PackMismatchError } from '@opensinnoh/game';
import { runReplay } from '../replay.ts';
import { layoutMessage, measureWith, overflow } from '../../packages/text/src/layout.ts';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { HGSS_STAND_IN } from '../hgss-stand-in.ts';
import { romSlice } from '../rom.ts';

const romPath = process.env.OPENSINNOH_NDS_ROM;
const MOD = 'fogbound-valley';
const PATH = `${MOD}:MISTWARD_PATH`;
const HOLLOW = `${MOD}:ECHO_HOLLOW`;
const WOODS = `${MOD}:FOGWOOD`;
const GLADE = `${MOD}:FOGBOUND_VALLEY`;
const MERE = `${MOD}:MISTMERE`;
const ROUTE = 'platinum:MAP_HEADER_ROUTE_210_NORTH';
const QUEST = `${MOD}:VAR_FOGBOUND_QUEST`;
const STEP = `${MOD}:VAR_WOODS_STEP`;

type Dir = 'up' | 'down' | 'left' | 'right';
/** Straight walks, each to the tile it ends on: press, wait for the last step to start, release, settle. */
const walk = (...legs: [Dir, number, number][]) => legs.map(([d, x, z]) => `+0 press ${d}\nuntil position ${x} ${z} 300\n+0 release ${d}\nuntil idle 300`).join('\n');
/** Turn to face `d` without stepping (what is there blocks the step). */
const face = (d: Dir) => `+0 press ${d}\n+2 release ${d}\nuntil idle`;
/** Talk to (or read) what the player faces: A, then the first message. */
const talk = '+1 press a\n+1 release a\nuntil message';
/** Walks `d` off the zone by one of its exits, into `zone`. */
const leave = (d: Dir, zone: string) => `+0 press ${d}\nuntil state player.zone "${zone}"\n+0 release ${d}\nuntil idle`;
/** One of the Fogwood's paths that leads back to its start (the true path's next turn, or a wrong one). */
const turn = (d: Dir) => `+0 press ${d}\nuntil position 33 54 300\n+0 release ${d}\nuntil idle`;

/** The Fogwood's routes from its start (33, 54) to the end of each path, the last step onto the exit left to take. */
const TO_NORTH = walk(['right', 43, 54], ['up', 43, 33]);
const TO_WEST = walk(['right', 43, 54], ['up', 43, 41], ['left', 33, 41]);
const TO_NORTHWEST = walk(['right', 43, 54], ['up', 43, 41], ['left', 33, 41], ['up', 33, 33]);

/** The elder's first talk: his tale, yes, the Compass, the warp in and the first steps into the mist. */
const ENTER = `warp ${ROUTE} 548 525 left
+0 wild flee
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
+0 assert map ${PATH}
+0 assert position ${PATH} 59 48
+0 assert text ${MOD}:Text_ArriveDay 0
advance message
until idle
+0 assert var ${QUEST} 1`;

/** Setup for a strong lead (the walks' wild encounters flee: `+0 wild flee` after the setup's warp). */
const SETUP = `set var platinum:VAR_CELESTIC_TOWN_STATE 2
party 0 platinum:SPECIES_INFERNAPE 70 platinum:MOVE_FLAMETHROWER platinum:MOVE_CLOSE_COMBAT`;

describe.skipIf(!romPath)('Fogbound Valley expansion (OPENSINNOH_NDS_ROM)', () => {
  let base: PackData;
  const modDir = join(import.meta.dirname, `../../packs/${MOD}`);
  const mod = readPackFolder((p) => (existsSync(join(modDir, p)) ? readFileSync(join(modDir, p), 'utf8') : undefined), `packs/${MOD}`);
  beforeAll(() => {
    ({ pack: base } = romSlice());
  }, 60_000);

  const newGame = (packs: PackData[]) => createGame({ packs, createWorld, createScriptRunner, createBattle, seed: 1, now: () => '2026-01-01T00:00:00.000Z' });
  const play = async (replay: string, beforeLine?: (g: ReturnType<typeof createGame>, line: ReplayLine) => void) => {
    const g = newGame([base, HGSS_STAND_IN, mod]);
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
    expect(texts.length).toBeGreaterThan(60);
    expect(texts.flatMap((t) => overflow(layoutMessage(t.text, ['WWWWWWW'], measure)).map((o) => `${t.id}: ${o}`))).toEqual([]);
  });

  it("places every zone's people, finds, carvings and exits where the player can reach them from where they arrive", () => {
    const { registries } = loadGamePacks([base, HGSS_STAND_IN, mod]);
    /** Each zone and the tiles the player arrives on (the scripts' warps in). */
    const arrivals: Record<string, [number, number][]> = {
      [PATH]: [[59, 48], [36, 47]],
      [HOLLOW]: [[11, 15], [11, 2]],
      [WOODS]: [[33, 54], [43, 33], [53, 33]],
      [GLADE]: [[16, 20]],
      [MERE]: [[22, 11]],
    };
    for (const [id, starts] of Object.entries(arrivals)) {
      const zone = registries.zones.get(id as Id)!;
      const matrix = registries.matrices.get(zone.matrix)!;
      const tile = (x: number, z: number) => {
        if (x < 0 || z < 0 || x >= matrix.width * 32 || z >= matrix.height * 32) return 0x8000;
        const chunk = registries.chunks.get(matrix.chunks[Math.floor(x / 32) + Math.floor(z / 32) * matrix.width]!)!;
        return chunk.tiles[(x % 32) + (z % 32) * 32]!;
      };
      const walkable = (x: number, z: number) => (tile(x, z) & 0x8000) === 0;
      // Objects in the way (not the ones that only appear in a scene, on blocked or watery tiles: the dragon).
      const blocking = new Set(zone.events.objects.filter((o) => walkable(o.x, o.z)).map((o) => `${o.x},${o.z}`));
      /** An exit (a coord on the always-0 map var; the others are scenes): stepping onto it leaves the zone. */
      const exit = (x: number, z: number) =>
        zone.events.coords.some((c) => c.var === `${MOD}:VAR_VALLEY_EXIT` && x >= c.x && x < c.x + c.width && z >= c.z && z < c.z + c.length);
      const seen = new Set(starts.map(([x, z]) => `${x},${z}`));
      for (const queue = starts.map(([x, z]) => [x, z]); queue.length; ) {
        const [x, z] = queue.shift()!;
        if (exit(x!, z!)) continue;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = `${x! + dx!},${z! + dz!}`;
          if (seen.has(k) || blocking.has(k) || !walkable(x! + dx!, z! + dz!)) continue;
          seen.add(k);
          queue.push([x! + dx!, z! + dz!]);
        }
      }
      for (const [x, z] of starts) expect(exit(x, z), `${id}: arrival (${x}, ${z}) is not on an exit`).toBe(false);
      const beside = (x: number, z: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => seen.has(`${x + dx!},${z + dz!}`));
      // (Objects without a label only appear in a scene: the dragon's flight, Corwin running up the jetty.)
      for (const o of zone.events.objects.filter((o) => o.label)) expect(beside(o.x, o.z), `${id}: object ${o.localId} at (${o.x}, ${o.z}) has a reachable tile beside it`).toBe(true);
      for (const b of zone.events.bgs) expect(beside(b.x, b.z), `${id}: bg ${b.label} at (${b.x}, ${b.z})`).toBe(true);
      for (const c of zone.events.coords) expect(seen.has(`${c.x},${c.z}`), `${id}: coord ${c.label} at (${c.x}, ${c.z})`).toBe(true);
      expect(seen.size, `${id}: a walk worth the name`).toBeGreaterThan(60);
    }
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
    const vanilla = newGame([base]);
    expect(vanilla.load(structuredClone(save))).toMatchObject({ removed: [`hgss@${HGSS_STAND_IN.manifest.version}`, `${MOD}@${mod.manifest.version}`] });
    expect(vanilla.state.objects.some((o) => o.localId === 100)).toBe(false);
    const again = newGame([base, HGSS_STAND_IN, mod]);
    expect(again.load(saved(vanilla))).toMatchObject({ added: [`hgss@${HGSS_STAND_IN.manifest.version}`, `${MOD}@${mod.manifest.version}`] });
  });

  it('the quest on foot: notebook, carvings, the Fogwood, Corwin, the stones, the dragon (run, then caught), home, the reward', async () => {
    /** The music of the Dragonite's battles, when the replay's battle action runs in it. */
    const battleMusic: (Id | null)[] = [];
    const g = await play(
      `
${SETUP}
give item platinum:ITEM_MASTER_BALL 1
${ENTER}
${walk(['left', 51, 48], ['down', 51, 60], ['left', 48, 60])}
${face('left')}
${talk}
+0 assert text ${MOD}:Text_NotesFound 0
advance message
until idle
+0 assert flag ${MOD}:FLAG_FOUND_NOTES true
${walk(['left', 42, 60], ['up', 42, 56], ['left', 39, 56], ['up', 39, 47], ['left', 36, 47])}
${leave('left', HOLLOW)}
+0 assert position ${HOLLOW} 11 15
${walk(['left', 6, 15], ['up', 6, 6], ['right', 11, 6], ['down', 11, 12])}
${talk}
+0 assert text ${MOD}:Text_CarvingNoon 0
advance message
until idle
+0 assert flag ${MOD}:FLAG_VERSE_NOON true
+0 reload
${walk(['up', 11, 2], ['left', 2, 2], ['down', 2, 11])}
${face('left')}
${talk}
+0 assert text ${MOD}:Text_CarvingDusk 0
advance message
until idle
${walk(['up', 2, 2], ['right', 20, 2], ['down', 20, 11])}
${face('right')}
${talk}
+0 assert text ${MOD}:Text_CarvingDawn 0
advance message
until idle
+0 assert flag ${MOD}:FLAG_VERSE_DAWN true
+0 press left
until message
+0 release left
+0 assert position ${HOLLOW} 19 11
+0 assert state objects[localId=2].z 12
+0 assert text ${MOD}:Text_TamerIntro 0
advance message
until battle
battle auto 20000
until idle
+0 assert battle trainer ${MOD}:TRAINER_DRAGON_TAMER_ROURKE won
+0 assert flag ${MOD}:FLAG_BEAT_TAMER true
${walk(['up', 19, 2], ['left', 11, 2])}
${leave('up', WOODS)}
+0 assert position ${WOODS} 33 54
${TO_WEST}
+0 press left
until message
+0 release left
+0 assert text ${MOD}:Text_WoodsLost 0
advance message
until idle
+0 assert position ${WOODS} 33 54
+0 assert var ${STEP} 0
${TO_NORTH}
${turn('up')}
+0 assert var ${STEP} 1
${TO_WEST}
${turn('left')}
+0 assert var ${STEP} 2
+0 reload
${walk(['right', 43, 54], ['up', 43, 42], ['right', 54, 42], ['down', 54, 48])}
${talk}
advance message
until idle
+0 assert flag ${MOD}:FLAG_ITEM_DRAGON_SCALE true
${walk(['up', 54, 33])}
${turn('up')}
+0 assert var ${STEP} 3
${TO_NORTHWEST}
+0 press up
until message
+0 release up
+0 assert text ${MOD}:Text_CorwinFound 0
advance message
until idle
+0 assert var ${QUEST} 2
+0 assert var ${STEP} 0
+0 assert flag ${MOD}:FLAG_HIDE_HIKER_PATH false
${TO_NORTH}
${leave('up', GLADE)}
+0 assert position ${GLADE} 16 20
${walk(['up', 16, 13], ['right', 20, 13])}
${talk}
+0 assert text ${MOD}:Text_StoneDawnTitle 0
advance message
until idle
+0 assert var ${QUEST} 2
${walk(['left', 16, 13], ['down', 16, 17], ['left', 12, 17], ['up', 12, 14], ['left', 11, 14])}
${talk}
+0 assert text ${MOD}:Text_StoneDuskTitle 0
advance message
until idle
+0 assert var ${QUEST} 3
${walk(['right', 16, 14], ['up', 16, 10], ['right', 18, 10])}
${talk}
+0 assert text ${MOD}:Text_StoneNoonTitle 0
advance message
until idle
+0 assert var ${QUEST} 4
+0 reload
${walk(['down', 18, 13], ['right', 20, 13])}
${talk}
+0 assert text ${MOD}:Text_StoneDawnTitle 0
advance message
until message
+0 assert text ${MOD}:Text_Roar 0
+0 assert state partyFollower.facing "up"
advance message
until message
+0 assert text ${MOD}:Text_CorwinLook 0
advance message
until message
+0 assert text ${MOD}:Text_GruntFlee 0
advance message
until message
+0 assert text ${MOD}:Text_FlyBy 0
+0 assert flag ${MOD}:FLAG_HIDE_FLYBY true
advance message
until message
+0 assert text ${MOD}:Text_CorwinLake 0
advance message
until idle
+0 assert var ${QUEST} 5
+0 assert flag ${MOD}:FLAG_HIDE_GRUNT true
${walk(['left', 16, 13])}
${leave('down', WOODS)}
+0 assert position ${WOODS} 43 33
${walk(['down', 43, 42], ['right', 54, 42])}
${leave('up', MERE)}
+0 assert position ${MERE} 22 11
${walk(['down', 22, 14], ['left', 19, 14], ['down', 19, 16], ['left', 18, 16], ['down', 18, 34], ['right', 20, 34], ['down', 20, 36], ['right', 21, 36], ['down', 21, 38], ['right', 29, 38])}
+0 press up
until message
+0 release up
+0 assert position ${MERE} 29 35
+0 assert text ${MOD}:Text_LakeChurns 0
advance message
until message
+0 assert text ${MOD}:Text_DragonDescends 0
+0 assert flag ${MOD}:FLAG_HIDE_DRAGONITE false
advance message
until battle
+0 battle run
until message
+0 assert text ${MOD}:Text_DragoniteWaits 0
advance message
until idle
+0 assert battle scripted platinum:SPECIES_DRAGONITE fled
+0 assert var ${QUEST} 5
+0 reload
${walk(['up', 29, 34])}
${talk}
+0 assert text ${MOD}:Text_DragonWatches 0
advance message
until message
+0 assert text ${MOD}:Text_DragonDescends 0
advance message
until battle
battle catch platinum:ITEM_MASTER_BALL 20000
until message
+0 assert text ${MOD}:Text_MistLifts 0
advance message
until message
+0 assert text ${MOD}:Text_CorwinBye 0
advance message
until idle
+0 assert var ${QUEST} 6
+0 assert state weather "platinum:OVERWORLD_WEATHER_CLEAR"
+0 assert party 1 platinum:SPECIES_DRAGONITE
+0 assert flag ${MOD}:FLAG_HIDE_CORWIN_MERE true
${walk(['down', 29, 38], ['left', 21, 38], ['up', 21, 36], ['left', 20, 36], ['up', 20, 34], ['left', 18, 34], ['up', 18, 16], ['right', 19, 16], ['up', 19, 14], ['right', 22, 14], ['up', 22, 11])}
${leave('left', ROUTE)}
+0 assert position ${ROUTE} 548 525
${face('left')}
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
+0 assert map ${GLADE}
+0 assert state weather "platinum:OVERWORLD_WEATHER_CLEAR"
+0 assert flag ${MOD}:FLAG_VALLEY_CALM true
+0 assert flag ${MOD}:FLAG_HIDE_DRAGONITE true
`,
      (g, line) => {
        if ((line.action.type === 'battle' || line.action.type === 'battle-catch') && g.state.vars[QUEST as Id] === 5) battleMusic.push(g.sound.currentBgm());
      },
    );
    // The Dragonite's battle music is its static encounter's (the legendary theme), the first time and after the run
    // (in both of the replay's runs).
    expect(battleMusic).toEqual(Array(4).fill('platinum:SEQ_BA_SECRET2'));
    // The glade's calm music now, day and night (its altMusic, by the flag the battle's end sets).
    g.advance(120);
    expect(g.sound.fieldBgm(GLADE as Id)).toBe('platinum:SEQ_D_LAKE');
    expect(g.sound.currentBgm()).toBe('platinum:SEQ_D_LAKE');
    // The glade after the tale: clear skies, Corwin and the Grunt gone, the stones still there.
    // (256: the following Pokémon, the Infernape.)
    expect(g.world.view().actors.map((a) => a.localId).sort((a, b) => a - b)).toEqual([3, 4, 5, 255, 256]);
    const bag = Object.values(g.state.bag).flat();
    for (const item of ['platinum:ITEM_DRACO_PLATE', 'platinum:ITEM_DRAGON_SCALE']) expect(bag.filter((slot) => slot.item === item)).toEqual([{ item, count: 1 }]);
    const dragonite = g.state.party[1]!;
    expect(dragonite.level).toBe(50);
    // The static encounter's set moves and held item (caught at once: the Lum Berry is still held).
    expect(dragonite.moves).toEqual(['platinum:MOVE_DRAGON_RUSH', 'platinum:MOVE_AQUA_TAIL', 'platinum:MOVE_THUNDER_PUNCH', 'platinum:MOVE_ROOST']);
    expect(dragonite.heldItem).toBe('platinum:ITEM_LUM_BERRY');
    expect(g.state.flags[`${MOD}:FLAG_HIDE_CORWIN_ROUTE_210` as Id]).toBe(false);
    // In the glade the save still uses the expansion (where the player stands, the caught Dragonite's met zone):
    // it does not load without it.
    const vanilla = newGame([base]);
    const save = saved(g);
    expect(() => vanilla.load(structuredClone(save))).toThrow(PackMismatchError);
    expect(() => vanilla.load(structuredClone(save))).toThrow(/the save still uses fogbound-valley$/);
  }, 300_000);

  it('just out of the mist, the save loads without the expansion: the previous zone becomes Route 210', async () => {
    const g = await play(`
${SETUP}
${ENTER}
${leave('right', ROUTE)}
`);
    const save = saved(g);
    expect(save.state.previousZone).toBe(PATH);
    const vanilla = newGame([base]);
    expect(vanilla.load(structuredClone(save))).toMatchObject({ removed: [`hgss@${HGSS_STAND_IN.manifest.version}`, `${MOD}@${mod.manifest.version}`] });
    expect([vanilla.state.player.zone, vanilla.state.previousZone]).toEqual([ROUTE, ROUTE]);
  }, 120_000);

  it('the optional Grunt and Ace Trainer; a stone without its verse; leaving mid-quest keeps every place as it was', async () => {
    const g = await play(`
${SETUP}
set var ${QUEST} 2
set var ${MOD}:VAR_FOGBOUND_ARRIVED 1
set flag ${MOD}:FLAG_HAS_COMPASS true
set flag ${MOD}:FLAG_VERSE_DUSK true
warp ${GLADE} 16 20 up
+0 wild flee
until idle
${walk(['up', 16, 12], ['left', 13, 12])}
${face('left')}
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
${walk(['down', 13, 14], ['left', 11, 14])}
${talk}
advance message
until idle
+0 assert var ${QUEST} 3
${walk(['right', 16, 14], ['up', 16, 10], ['right', 18, 10])}
${talk}
+0 assert text ${MOD}:Text_StoneNoonTitle 0
+1 press a
+1 release a
until message
+0 assert text ${MOD}:Text_StoneWorn 0
advance message
until idle
+0 assert var ${QUEST} 3
${walk(['left', 16, 10], ['down', 16, 13])}
${leave('down', WOODS)}
${walk(['down', 43, 54], ['left', 33, 54])}
${leave('left', HOLLOW)}
+0 assert position ${HOLLOW} 11 2
${walk(['down', 11, 6], ['left', 6, 6], ['down', 6, 15], ['right', 11, 15])}
${leave('down', PATH)}
+0 assert position ${PATH} 36 47
${walk(['right', 39, 47], ['down', 39, 51], ['right', 54, 51])}
+0 press down
until message
+0 release down
+0 assert position ${PATH} 54 53
+0 assert state objects[localId=3].x 55
+0 assert text ${MOD}:Text_AceIntro 0
advance message
until battle
battle auto 20000
until idle
+0 assert flag ${MOD}:FLAG_BEAT_ACE true
+0 assert facing player right
${talk}
+0 assert text ${MOD}:Text_AceAfter 0
advance message
until idle
${walk(['up', 54, 51], ['right', 58, 51], ['up', 58, 48])}
${leave('right', ROUTE)}
${face('left')}
${talk}
+0 assert text ${MOD}:Text_ElderStones 0
advance message
until yesno
+0 assert text ${MOD}:Text_ElderAgain 0
+1 press a
+1 release a
until idle
+0 assert position ${PATH} 59 48
+0 assert var ${QUEST} 3
+0 assert state weather "platinum:OVERWORLD_WEATHER_FOG"
`);
    // The Ace Trainer, beaten, stays to talk; her flag remembers the battle.
    expect(g.world.view().actors.map((a) => a.localId)).toContain(3);
  }, 300_000);

  it("the dragon flies: high over the glade, low over the pond and away; then down out of the mist onto Mistmere's jetty", async () => {
    const verses = ['DUSK', 'NOON', 'DAWN'].map((v) => `set flag ${MOD}:FLAG_VERSE_${v} true`).join('\n');
    const g = newGame([base, HGSS_STAND_IN, mod]);
    const run = (replay: string) => runReplay(gameDriver(g), replay, { registries: g.registries, seed: 1 });
    /** Ticks on (with A on each message) while object `localId` is out, recording where it is drawn. */
    const watch = (localId: number, until: () => boolean) => {
      /** Its tile, its ground, how far above it the sprite is drawn, and so the height of the sprite. */
      const seen: { x: number; z: number; y: number; altitude: number; top: number }[] = [];
      for (let i = 0; i < 900 && !until(); i++) {
        g.advance(1);
        const a = g.world.view().actors.find((a) => a.localId === localId);
        if (a) seen.push({ x: Math.floor(a.cur[0] / 16), z: Math.floor(a.cur[2] / 16), y: a.cur[1], altitude: a.altitude?.cur ?? 0, top: a.cur[1] + (a.altitude?.cur ?? 0) });
      }
      return seen;
    };
    expect(
      (await run(`
${SETUP}
set var ${QUEST} 4
set var ${MOD}:VAR_FOGBOUND_ARRIVED 1
set flag ${MOD}:FLAG_HIDE_GRUNT true
${verses}
warp ${GLADE} 20 13 right
+0 wild flee
until idle
${talk}
advance message
until message
+0 assert text ${MOD}:Text_Roar 0
advance message
until message
+0 assert text ${MOD}:Text_CorwinLook 0
advance message
`)).error,
    ).toBeUndefined();
    const flight = watch(7, () => g.snapshot().view.message !== null);
    expect(flight.length).toBeGreaterThan(80);
    // In from the west high up, lowest over the pond (its tiles east of the reading spot), away north higher still.
    expect(flight[0]!.altitude).toBeGreaterThan(120);
    const pond = flight.filter((f) => f.z === 15 && f.x >= 15);
    expect(pond.length).toBeGreaterThan(8);
    expect(Math.min(...pond.map((f) => f.altitude))).toBe(56);
    expect(flight.at(-1)!).toMatchObject({ x: 18, z: 5, altitude: 192 });
    // Its tile, and so its shadow and every rule of the field, stays on the ground.
    expect(Math.max(...flight.map((f) => f.y))).toBeLessThan(16);
    expect(g.world.view().actors.some((a) => a.localId === 7)).toBe(false);

    expect(
      (await run(`
${SETUP}
set var ${QUEST} 5
set var ${MOD}:VAR_FOGBOUND_ARRIVED 1
warp ${MERE} 29 36 up
+0 wild flee
until idle
+0 press up
until message
+0 release up
+0 assert text ${MOD}:Text_LakeChurns 0
advance message
`)).error,
    ).toBeUndefined();
    const descent = watch(1, () => g.snapshot().view.message !== null);
    // Out of the flash high over the lake, gliding down onto the jetty's end, where the battle waits.
    // Out of the flash high above the jetty's end, coming down evenly onto it, where the battle waits.
    expect(descent.every((d) => d.x === 29 && d.z === 33)).toBe(true);
    expect(descent[0]!.altitude).toBe(112);
    expect(descent.at(-1)!.altitude).toBe(0);
    for (const [a, b] of descent.map((d, i) => [d, descent[i + 1]] as const)) if (b) expect(b.altitude, 'down and never up').toBeLessThanOrEqual(a.altitude);
    expect(descent.filter((d) => d.altitude > 0 && d.altitude < 112).length, 'a slow descent').toBeGreaterThan(50);
    g.advance(120);
    expect(g.snapshot().view.message!.text).toContain('descended');
  }, 120_000);

  it("a save of the expansion's previous version, standing in the glade mid-quest, loads and plays on", async () => {
    const g = await play(`
${SETUP}
set var ${QUEST} 3
warp ${GLADE} 16 20 up
+0 wild flee
until idle
`);
    const save = saved(g);
    const entry = save.state.packs.find((p) => p.id === MOD)!;
    entry.version = '0.4.0';
    // Beaten by talking to him in that version: the flag is the Dragon Tamer's defeated flag now (he spots no one).
    save.state.flags[`${MOD}:FLAG_BEAT_TAMER` as Id] = true;
    const next = newGame([base, HGSS_STAND_IN, mod]);
    expect(next.load(structuredClone(save))).toMatchObject({ updated: [`${MOD}@0.4.0→${mod.manifest.version}`] });
    expect(next.state.player.zone).toBe(GLADE);
    expect(next.state.flags[`${MOD}:FLAG_BEAT_TAMER` as Id]).toBe(true);
    // Its stones are there.
    expect(next.world.view().actors.map((a) => a.localId)).toEqual(expect.arrayContaining([3, 4, 5]));
  }, 120_000);
});
