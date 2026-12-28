/**
 * Johto J10, Blackthorn City and the ring, headless (docs/research/johto-expansion.md §4; both ROMs).
 *
 * - `j10-gym`: Blackthorn City, the Gym's three gondolas, its trainers and Clair.
 * - `j10-den`: the Dragon's Den, the shrine's five questions, the Rising Badge, TM59 and Elm's call.
 * - `j10-ring`: Routes 45 and 46 down to New Bark, and the Master Ball.
 * - The levels, losing to Clair, the gondolas in a save and after a blackout, a wrong answer, the Dratini, Waterfall, New Bark's
 *   shore, and a J9 save (the expansion at 0.9.0).
 *
 * The Kimono Girls, Bell Tower and Ho-Oh are in johto-hooh.rom.test.ts, the walk search and the talk sweep in
 * johto-ring.rom.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { dexOf, levelledTrainer, setupPokemon } from '@opensinnoh/contracts';
import { heal, type Id } from '@opensinnoh/core';
import { at, expectJohtoStubs, johtoGame, part, playedEnd, playedFrom, playJohto, savedGame, upToBattle } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { DETERMINISM } from '../replay.ts';
import { SEEDS } from '../soak.ts';

const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490', 'duplicate-local-id'];
const SEVEN = ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG', 'STORM', 'MINERAL', 'GLACIER'].map((b) => `hgss:BADGE_${b}` as Id);
const RISING = 'hgss:BADGE_RISING' as Id;
const flag = (n: string) => `hgss:FLAG_${n}` as Id;
const variable = (n: string) => `hgss:VAR_${n}` as Id;

type Save = ReturnType<typeof savedGame>;
const count = (save: Save['state'], item: string) => Object.values(save.bag).flat().filter((i) => i.item === item).reduce((n, i) => n + i.count, 0);

describe.skipIf(!JOHTO_ROMS)("Johto J10: Blackthorn City, the Dragon's Den and the ring (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)", () => {
  for (const file of ['j10-gym.replay', 'j10-den.replay', 'j10-ring.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips, a save in every zone and with the gondolas in every place`, async () => {
        const other = johtoGame(seed);
        const saved = new Set<string>();
        const { game, result, battles } = await playJohto(file, seed, (game) => {
          const { zone } = game.state.player;
          const here = `${zone} ${zone === 'hgss:MAP_BLACKTHORN_GYM' ? JSON.stringify(game.state.mapFeatures) : ''}`;
          if (saved.has(here) || !game.canSave()) return;
          saved.add(here);
          const save = JSON.parse(JSON.stringify(game.save())) as Save;
          other.load(save);
          const loaded = savedGame(other).state;
          expect([loaded.player, loaded.mapFeatures], here).toEqual([save.state.player, save.state.mapFeatures]);
        });
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts, saved in ${saved.size} places; battles ${battles.map((b) => b.levels.join('/')).join(', ')}; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
      }, 900_000);

  it('Clair stands 5 above the band, her Gym at it, and the last routes at the eighth Badge’s', () => {
    const { registries } = johtoGame(1);
    const best = (id: Id, badges: Id[]) => Math.max(...levelledTrainer(registries, badges, registries.trainers.get(id)!).party.map((m) => m.level));
    const inZone = (zone: string) => registries.zones.get(`hgss:MAP_${zone}` as Id)!.events.objects.flatMap((o) => (o.trainer ? [o.trainer.id] : []));
    expect(best('hgss:TRAINER_LEADER_CLAIR_CLAIR' as Id, [...SEVEN])).toBe(64);
    expect(inZone('BLACKTHORN_GYM')).toHaveLength(5);
    for (const id of [...inZone('BLACKTHORN_GYM'), ...inZone('DRAGONS_DEN')]) expect(best(id, [...SEVEN]), id).toBe(59);
    expect(inZone('ROUTE_45').length + inZone('ROUTE_46').length).toBeGreaterThanOrEqual(8);
    for (const id of [...inZone('ROUTE_45'), ...inZone('ROUTE_46')]) expect(best(id, [...SEVEN, RISING]), id).toBe(60);
  });

  it("losing to Clair leads to Blackthorn's Center; the gondolas wait where they began, and she takes the challenge again", async () => {
    const start = savedGame(await playedEnd('j9-icepath.replay'));
    const { game: before } = await playedFrom(start, part('j10-gym.replay', undefined, 'Clair'));
    const save = savedGame(before);
    const party = structuredClone(save.state.party);
    const { x, z, facing } = save.state.player;
    const way = part('j10-gym.replay', 'Clair');
    const weak = structuredClone(save);
    weak.state.party = [setupPokemon(weak.state, before.registries, 0, 'platinum:SPECIES_MAGIKARP' as Id, 5, ['platinum:MOVE_SPLASH' as Id])];
    const { game } = await playedFrom(weak, `until idle\n${upToBattle(way)}battle auto 90000\nadvance text 6000\nuntil state player.zone "hgss:MAP_BLACKTHORN_POKECENTER_1F" 3000\nadvance text 6000\nuntil idle 1200`);
    expect(game.state.flags[flag('UNK_0D1')] ?? false).toBe(false);
    const lost = savedGame(game);
    lost.state.party = party;
    for (const mon of party) heal(dexOf(before.registries), mon);
    // Back through the front door: the first ride again.
    const { game: gym } = await playedFrom(at(lost, 'BLACKTHORN', 668, 152, 'up'), 'until idle\n+0 press up\nuntil state player.zone "hgss:MAP_BLACKTHORN_GYM" 900\n+0 release up\nuntil idle 900', 'arrival');
    expect(gym.state.mapFeatures).toEqual({ kind: 'blackthorn-gym', gondolas: [{ x: 13, z: 75, turn: 0 }, expect.anything(), expect.anything()] });
    const { game: won } = await playedFrom(at(lost, 'BLACKTHORN_GYM', x, z, facing), `until idle\n${way}`, 'arrival');
    expect(won.state.flags[flag('UNK_0D1')]).toBe(true);
  }, 300_000);

  it('the shrine: a wrong answer asks again, and the Dratini that comes after knows no Extreme Speed', async () => {
    const start = savedGame(await playedEnd('j10-gym.replay'));
    start.state.party[4] = setupPokemon(start.state, johtoGame(1).registries, 4, 'platinum:SPECIES_GYARADOS' as Id, 65, ['platinum:MOVE_WATERFALL' as Id, 'platinum:MOVE_WHIRLPOOL' as Id]);
    const { game: before } = await playedFrom(start, part('j10-den.replay', undefined, 'the shrine'));
    const enter = '+0 press up\nuntil state player.zone "hgss:MAP_DRAGONS_DEN_SHRINE" 1200\n+0 release up\n';
    const pick = (down: number) => `advance text 6000\n${'+6 press down\n+3 release down\n'.repeat(down)}+6 press a\n+3 release a\n`;
    const answers = (first: number) => `${enter}${(first ? [first, 0, 0, 1, 0, 1] : [0, 0, 1, 0, 1]).map(pick).join('')}advance text 6000\nuntil idle 3000`;
    for (const wrong of [false, true]) {
      // `advance text` ends at each menu.
      const { game } = await playedFrom(savedGame(before), answers(wrong ? 1 : 0));
      expect([game.state.badges.includes(RISING), game.state.flags[flag('FAILED_DRAGONS_DEN_QUIZ')] ?? false], `wrong ${wrong}`).toEqual([true, wrong]);
      const after = savedGame(game);
      after.state.flags[flag('GOT_TM59_FROM_CLAIR')] = true;
      const talk = 'until idle\n+0 press up\n+2 release up\nuntil idle\n+1 press a\n+1 release a\nadvance text 6000\n';
      // No room: he keeps it.
      const elder = game.registries.zones.get('hgss:MAP_DRAGONS_DEN_SHRINE' as Id)!.events.objects[0]!;
      const there = at(after, 'DRAGONS_DEN_SHRINE', elder.x, elder.z + 1, 'up');
      while (there.state.party.length < 6) there.state.party.push(structuredClone(there.state.party[0]!));
      const { game: full } = await playedFrom(there, `${talk}until idle 1200`, 'arrival');
      expect([full.state.party.length, full.state.flags[flag('GOT_DRATINI_FROM_MASTER_JUST_NOW')] ?? false]).toEqual([6, false]);
      there.state.party.length = 5;
      // No nickname.
      const { game: got } = await playedFrom(there, `${talk}+6 press b\n+3 release b\nadvance text 6000\nuntil idle 1200`, 'arrival');
      const dratini = got.state.party[5]!;
      expect(dratini).toMatchObject({ species: 'platinum:SPECIES_DRATINI', level: 15 });
      expect(dratini.moves.includes('platinum:MOVE_EXTREME_SPEED' as Id)).toBe(!wrong);
    }
  }, 300_000);

  it('Waterfall up the falls of Mt. Mortar with the Rising Badge, not without it, and Kiyo with his Tyrogue behind them', async () => {
    const climb = 'until idle\n+1 press a\n+1 release a\nadvance text 6000\n+1 press a\n+1 release a\nadvance text 6000\nuntil idle 3000';
    for (const [file, z] of [['j10-gym.replay', 23], ['j10-den.replay', 21]] as const) {
      const save = at(savedGame(await playedEnd(file)), 'MOUNT_MORTAR_1F_ENTRANCE', 45, 23, 'up');
      save.state.party[5] = setupPokemon(save.state, johtoGame(1).registries, 5, 'platinum:SPECIES_GYARADOS' as Id, 65, ['platinum:MOVE_SURF' as Id, 'platinum:MOVE_WATERFALL' as Id]);
      save.state.playerState = 'surf';
      expect((await playedFrom(save, climb, 'arrival')).game.state.player, file).toMatchObject({ x: 45, z });
    }
    const kiyo = at(savedGame(await playedEnd('j10-ring.replay')), 'MOUNT_MORTAR_B1F', 41, 19, 'up');
    kiyo.state.party.length = 5;
    const { game } = await playedFrom(kiyo, 'until idle\n+1 press a\n+1 release a\nadvance text 6000\nbattle auto 90000\nadvance text 6000\n+6 press b\n+3 release b\nadvance text 6000\nuntil idle 1200', 'arrival');
    expect(game.state.party[5]).toMatchObject({ species: 'platinum:SPECIES_TYROGUE', level: 10 });
  }, 300_000);

  it("New Bark's shore: Mom, then the friend, then the sailor hold the player back", async () => {
    const save = savedGame(await playedEnd('j10-ring.replay'));
    const go = 'until idle\n+0 press right\nuntil message 900\n+0 release right\nadvance text 6000\nuntil idle 1200';
    for (const z of [398, 399, 401]) {
      const shore: Save = structuredClone(save);
      for (const who of [1, 2]) {
        shore.state.vars[variable('SCENE_NEW_BARK_EAST_EXIT')] = who;
        const { game } = await playedFrom(at(shore, 'NEW_BARK', 698, z, 'right'), go, 'arrival');
        expect(game.state.player.x, `${who} at ${z}`).toBeLessThan(700);
      }
      // The legend met: HeartGold lets go, and the expansion's sailor, off the shore, does not.
      shore.state.vars[variable('SCENE_NEW_BARK_EAST_EXIT')] = 3;
      const surfing = at(shore, 'NEW_BARK', 701, z, 'right');
      surfing.state.playerState = 'surf';
      const { game } = await playedFrom(surfing, `until idle\n+0 press right\nuntil message 900\n+0 release right\n+0 assert text johto:Text_Route27Closed 0\nadvance text 6000\nuntil idle 1200`, 'arrival');
      expect(game.state.player).toMatchObject({ x: 701, z });
    }
  }, 300_000);

  it('a J9 save goes on, out of the Ice Path', async () => {
    const save = savedGame(await playedEnd('j9-icepath.replay'));
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.9.0';
    const { game, change } = await playedFrom(save, 'until idle\n+0 press down\nuntil state player.zone "hgss:MAP_BLACKTHORN" 1200\n+0 release down\nuntil idle 900');
    expect(change.updated).toEqual(['johto@0.9.0→0.10.0']);
    expect(game.state.player.zone).toBe('hgss:MAP_BLACKTHORN');
  }, 300_000);

  it('Elm gives one Master Ball', async () => {
    const save = savedGame(await playedEnd('j10-ring.replay'));
    const before = savedGame(await playedEnd('j10-den.replay'));
    const ball = 'platinum:ITEM_MASTER_BALL';
    expect([count(before.state, ball) + 1, before.state.vars[variable('SCENE_ELMS_LAB')]]).toEqual([count(save.state, ball), 8]);
  });
});
