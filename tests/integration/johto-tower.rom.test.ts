/**
 * Johto J9, Team Rocket's takeover, headless (docs/research/johto-expansion.md §4; both ROMs).
 *
 * - `j9-call`: Elm's call about the radio, and back to Goldenrod.
 * - `j9-petrel`: the uniform, the rival who pulls it off, and Petrel in the director's chair.
 * - `j9-underground`: the Basement Key, the shutters' switches, the real director's Card Key.
 * - `j9-takeover`: Proton, Ariana and Archer, the end of Team Rocket, the Rainbow Wing.
 * - Losing to each boss and coming back, leaving in the middle, a save in every zone, the uniform, the levels, the shelves,
 *   and a J8 save (the expansion at 0.8.0), which gets the call wherever it goes.
 *
 * Route 44, the Ice Path, the walk search and the talk sweep are in johto-icepath.rom.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { levelledTrainer, setupPokemon, wearsUniform, type AppView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { expectJohtoStubs, johtoGame, playedEnd, playedFrom, playJohto, readJohtoReplay, savedGame } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { DETERMINISM } from '../replay.ts';
import { SEEDS } from '../soak.ts';

const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490', 'duplicate-local-id'];
const TAKEOVER = 'hgss:VAR_SCENE_ROCKET_TAKEOVER' as Id;
const COSTUME = 'hgss:FLAG_SYS_ROCKET_COSTUME' as Id;
const CENTER = 'GOLDENROD_POKECENTER_1F';
const SEVEN = ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG', 'STORM', 'MINERAL', 'GLACIER'].map((b) => `hgss:BADGE_${b}` as Id);
/** Archer's music for the tower while the Rockets hold it. */
const TOWER_MUSIC = 'hgss:SEQ_GS_SENKYO';

type Save = ReturnType<typeof savedGame>;
const at = (save: Save, zone: string, x: number, z: number, facing: 'up' | 'down' | 'left' | 'right'): Save => {
  const s = structuredClone(save);
  s.state.player = { zone: `hgss:MAP_${zone}` as Id, x, z, y: 0, facing };
  delete s.state.partyFollower;
  return s;
};

/** A replay's timed lines from one of its comments (or its start) up to another (or its end). */
function part(file: string, from?: string, to?: string): string {
  const lines = readJohtoReplay(file).split('\n').filter((l) => !/^(from|set) /.test(l));
  const find = (mark: string) => {
    const i = lines.findIndex((l) => l.startsWith(`# ${mark}`));
    if (i < 0) throw new Error(`${file} has no "# ${mark}"`);
    return i;
  };
  return lines.slice(from ? find(from) : 0, to ? find(to) : undefined).join('\n');
}

const upToBattle = (lines: string) => lines.slice(0, lines.indexOf('battle auto')).replace(/advance text \d+\n$/, 'advance text 6000\n');

/** Whoever ends a part of the takeover: the replay, the comment before them, the one after, and what winning leaves. */
const BOSSES: { who: string; file: string; before: string; after?: string; from: string; done: (s: Save['state']) => boolean }[] = [
  { who: 'the Grunt the rival calls', file: 'j9-petrel.replay', before: 'the guard at the stairs', after: 'Petrel', from: 'j9-call.replay', done: (s) => s.vars[TAKEOVER] === 4 },
  { who: 'Petrel', file: 'j9-petrel.replay', before: 'Petrel', from: 'j9-call.replay', done: (s) => s.vars['hgss:VAR_UNK_40E7' as Id] === 2 },
  { who: 'the rival', file: 'j9-underground.replay', before: 'the rival', after: 'the three switches', from: 'j9-petrel.replay', done: (s) => s.vars['hgss:VAR_UNK_40A0' as Id] === 1 },
  { who: 'Proton', file: 'j9-takeover.replay', before: 'Proton', after: 'Ariana', from: 'j9-underground.replay', done: (s) => s.player.zone === 'hgss:MAP_GOLDENROD_RADIO_TOWER_5F' },
  { who: 'Ariana', file: 'j9-takeover.replay', before: 'Ariana', after: 'the lift', from: 'j9-underground.replay', done: (s) => s.player.x === 11 },
  { who: 'Archer', file: 'j9-takeover.replay', before: 'Archer', after: 'back down', from: 'j9-underground.replay', done: (s) => s.vars[TAKEOVER] === 5 },
];

function shelf(save: Save, zone: string, label: string): string {
  const game = johtoGame(1);
  game.load(at(save, zone, 5, 8, 'up'), 'arrival');
  savedGame(game);
  game.scripts.start({ label: `hgss:scr_seq_${label}` as Id, lastTalked: 0, source: 'object', zone: `hgss:MAP_${zone}` as Id });
  for (let t = 0; t < 2000 && game.app()?.app !== 'mart'; t++) {
    if (t % 8 === 0) game.press('a');
    if (t % 8 === 1) game.release('a');
    game.tick();
  }
  return (game.app() as Extract<AppView, { app: 'mart' }>).rows.map((r) => r.item.replace('platinum:ITEM_', '')).join(' ');
}

describe.skipIf(!JOHTO_ROMS)("Johto J9: Team Rocket's takeover of the Radio Tower (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)", () => {
  for (const file of ['j9-call.replay', 'j9-petrel.replay', 'j9-underground.replay', 'j9-takeover.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips and a save in every zone on the way`, async () => {
        // Each zone's first idle moment is saved and loaded in another game, which must stand where this one does.
        const other = johtoGame(seed);
        const saved = new Set<Id>();
        const { game, result, battles, started } = await playJohto(file, seed, (game) => {
          const { zone } = game.state.player;
          if (saved.has(zone) || !game.canSave()) return;
          saved.add(zone);
          const save = JSON.parse(JSON.stringify(game.save())) as Save;
          other.load(save);
          expect(savedGame(other).state.player, zone).toEqual(save.state.player);
        });
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts, saved in ${saved.size} zones; battles ${battles.map((b) => b.levels.join('/')).join(', ')}; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
        expect(started.includes(TOWER_MUSIC as Id)).toBe(file !== 'j9-call.replay');
      }, 900_000);

  it('Archer stands 5 above the band, the rival, the other executives and the Grunts at it', () => {
    const { registries } = johtoGame(1);
    const best = (t: string) => Math.max(...levelledTrainer(registries, [...SEVEN], registries.trainers.get(`hgss:TRAINER_${t}` as Id)!).party.map((m) => m.level));
    expect(best('EXECUTIVE_ARCHER_ARCHER')).toBe(64);
    // On his strongest parties, by the player's partner.
    for (const n of [12, 17, 18]) expect(best(`RIVAL_SILVER_${n}`)).toBe(59);
    for (const t of ['EXECUTIVE_PETREL_PETREL', 'EXECUTIVE_PROTON_PROTON_2', 'EXECUTIVE_ARIANA_ARIANA', 'TEAM_ROCKET_GRUNT_3', 'BURGLAR_ORSON']) expect(best(t), t).toBe(59);
  });

  for (const boss of BOSSES)
    it(`losing to ${boss.who} leads to Goldenrod's Center, and the story goes on from there`, async () => {
      const start = savedGame(await playedEnd(boss.from));
      const { game: before } = await playedFrom(start, part(boss.file, undefined, boss.before));
      const save = savedGame(before);
      expect(boss.done(save.state)).toBe(false);
      const party = structuredClone(save.state.party);
      const { zone, x, z, facing } = save.state.player;
      const way = part(boss.file, boss.before, boss.after);
      const weak = structuredClone(save);
      weak.state.party = [setupPokemon(weak.state, before.registries, 0, 'platinum:SPECIES_MAGIKARP' as Id, 5, ['platinum:MOVE_SPLASH' as Id])];
      const { game } = await playedFrom(weak, `${upToBattle(way)}battle auto 90000\nadvance text 6000\nuntil state player.zone "hgss:MAP_${CENTER}" 3000\nadvance text 6000\nuntil idle 1200`);
      const lost = savedGame(game);
      expect(boss.done(lost.state)).toBe(false);
      expect(lost.state.player.zone).toBe(`hgss:MAP_${CENTER}`);
      lost.state.party = party;
      if (boss.who.startsWith('the Grunt')) {
        // One step back: the uniform is gone, and the photo studio's Rocket has another.
        expect([lost.state.vars[TAKEOVER], lost.state.flags[COSTUME] ?? false]).toEqual([2, false]);
        const { game: again } = await playedFrom(at(lost, CENTER, 8, 13, 'up'), part(boss.file, undefined, boss.after), 'arrival');
        expect(boss.done(again.state)).toBe(true);
        return;
      }
      const { game: again } = await playedFrom(at(lost, zone.replace('hgss:MAP_', ''), x, z, facing), way, 'arrival');
      expect(boss.done(again.state)).toBe(true);
    }, 300_000);

  it('a player who leaves in the middle finds the story where it was', async () => {
    for (const [end, next] of [['j9-petrel.replay', 'j9-underground.replay'], ['j9-underground.replay', 'j9-takeover.replay']] as const) {
      const save = savedGame(await playedEnd(end));
      const home = save.state.player;
      // Away to New Bark, saved there, and back.
      const { game: away } = await playedFrom(at(save, 'NEW_BARK', 695, 402, 'down'), 'until idle 600', 'arrival');
      const back = at(savedGame(away), home.zone.replace('hgss:MAP_', ''), home.x, home.z, home.facing);
      const { game } = await playedFrom(back, part(next), 'arrival');
      expect(game.state.player).toEqual((await playedEnd(next)).state.player);
    }
  }, 600_000);

  it('the uniform: worn from the photo studio to the rival, on foot only, and not out of the city', async () => {
    const start = savedGame(await playedEnd('j9-call.replay'));
    const { game } = await playedFrom(start, part('j9-petrel.replay', undefined, 'the guard at the stairs'));
    expect(wearsUniform(game.state)).toBe(true);
    const uniform = savedGame(game);
    expect(game.world.view().actors.find((a) => a.localId === 255)!.sprite).toMatch(/^hgss:SPRITE_RHERO/);
    // The south road: a Rocket sends one of his own back.
    const { game: road } = await playedFrom(at(uniform, 'GOLDENROD', 358, 374, 'down'), 'until idle\n+0 press down\nuntil message 600\n+0 release down\nadvance text 3000\nuntil idle 900', 'arrival');
    expect(road.state.player.z).toBeLessThan(376);
    const { game: after } = await playedFrom(start, part('j9-petrel.replay', undefined, 'Petrel'));
    expect(wearsUniform(after.state)).toBe(false);
    expect(after.world.view().actors.find((a) => a.localId === 255)!.sprite).not.toMatch(/RHERO/);
  }, 300_000);

  it("the shelves during and after: Goldenrod's Department Store does not change, Mahogany's old woman is back behind her counter", async () => {
    const saves = [];
    for (const file of ['j8-glacier.replay', 'j9-petrel.replay', 'j9-takeover.replay']) saves.push(savedGame(await playedEnd(file)));
    const [before, during, after] = saves.map((s) => shelf(s, 'GOLDENROD_DEPARTMENT_STORE_2F', 'T25R1002_000'));
    expect([during, after]).toEqual([before, before]);
    // Whether the old woman is back at her counter.
    const there = (s: Save) => s.state.flags['hgss:FLAG_HIDE_MAHOGANY_SHOP_SALESWOMAN' as Id] !== true;
    expect(saves.map(there)).toEqual([false, false, true]);
  }, 300_000);

  it('a J8 save gets the call in Mahogany, Olivine, Cianwood or New Bark, once', async () => {
    const save = savedGame(await playedEnd('j8-glacier.replay'));
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.8.0';
    // That replay ends in Mahogany, where 0.9.0 rings at once: back to what 0.8.0 left.
    save.state.vars['hgss:VAR_MIDGAME_BADGES' as Id] = 4;
    save.state.vars[TAKEOVER] = 0;
    delete save.state.flags['hgss:FLAG_ROCKET_TAKEOVER_ACTIVE' as Id];
    for (const [zone, x, z] of [['MAHOGANY', 530, 176], ['OLIVINE', 298, 238], ['CIANWOOD', 172, 356], ['NEW_BARK', 695, 402]] as const) {
      const { game, change } = await playedFrom(at(save, zone, x, z, 'down'), 'until message 600\nadvance text 6000\nuntil idle 900', 'arrival');
      expect(change.updated, zone).toEqual(['johto@0.8.0→0.9.0']);
      expect([game.state.vars[TAKEOVER], game.state.flags['hgss:FLAG_ROCKET_TAKEOVER_ACTIVE' as Id]], zone).toEqual([2, true]);
      const { game: quiet } = await playedFrom(savedGame(game), 'until idle 600\n+60 assert message closed', 'arrival');
      expect(quiet.state.vars['hgss:VAR_MIDGAME_BADGES' as Id]).toBe(5);
    }
  }, 300_000);
});
