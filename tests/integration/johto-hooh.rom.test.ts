/**
 * Johto J10, the Kimono Girls and Ho-Oh, headless (docs/research/johto-expansion.md §4; both ROMs).
 *
 * - `j10-bell`: the rival before the Dance Theater, the five Kimono Girls one after another, the Clear Bell.
 * - `j10-hooh`: Bell Tower with the Rainbow Wing, its ten floors, the dance on the roof, Ho-Oh defeated.
 * - The levels, the theater lost halfway, Ho-Oh caught, fled from and lost to, leaving in the middle, the stairs without the
 *   feather or the bell.
 */
import { describe, expect, it } from 'vitest';
import { dexOf, levelledTrainer, setupPokemon } from '@opensinnoh/contracts';
import { heal, type Id } from '@opensinnoh/core';
import { at, expectJohtoStubs, johtoGame, part, playedEnd, playedFrom, playJohto, savedGame } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { DETERMINISM } from '../replay.ts';
import { SEEDS } from '../soak.ts';

const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490', 'duplicate-local-id'];
const EIGHT = ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG', 'STORM', 'MINERAL', 'GLACIER', 'RISING'].map((b) => `hgss:BADGE_${b}` as Id);
const GIRLS = ['ZUKI', 'NAOKO', 'MIKI', 'SAYO', 'KUNI'];
const HO_OH = 'platinum:SPECIES_HO_OH' as Id;
const flag = (n: string) => `hgss:FLAG_${n}` as Id;
const THEATER = 'hgss:VAR_UNK_410C' as Id;

type Save = ReturnType<typeof savedGame>;
/** The party before the test's own Pokémon, well again. */
const restore = (save: Save, party: Save['state']['party']) => {
  save.state.party = structuredClone(party);
  for (const mon of save.state.party) heal(dexOf(johtoGame(1).registries), mon);
};
const ENTER = '+0 press up\nuntil state player.zone "hgss:MAP_ECRUTEAK_DANCE_THEATER" 1200\n+0 release up\nadvance text 6000\n+1 press a\n+1 release a\n';
const TALK = '+1 press a\n+1 release a\n';

describe.skipIf(!JOHTO_ROMS)('Johto J10: the Kimono Girls, Bell Tower and Ho-Oh (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const file of ['j10-bell.replay', 'j10-hooh.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips and a save in every zone on the way`, async () => {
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
        if (file === 'j10-bell.replay') return;
        // The tower's ten floors and the roof, the girls' dance and Ho-Oh's own battle music; the bird at the wild band.
        expect([...saved].filter((z) => /MAP_BELL_TOWER_/.test(z))).toHaveLength(11);
        expect(started).toContain('hgss:SEQ_GS_E_MAIKO_MAI');
        expect(battles.at(-1)).toMatchObject({ levels: [55], species: [HO_OH] });
        expect(started).toContain('hgss:SEQ_GS_VS_HOUOU');
      }, 900_000);

  it('the Kimono Girls stand at the eighth Badge’s band', () => {
    const { registries } = johtoGame(1);
    for (const g of GIRLS) expect(Math.max(...levelledTrainer(registries, [...EIGHT], registries.trainers.get(`hgss:TRAINER_KIMONO_GIRL_${g}` as Id)!).party.map((m) => m.level)), g).toBe(60);
  });

  it('the theater lost halfway: Ecruteak’s Center, and Zuki starts again from the first', async () => {
    const start = savedGame(await playedEnd('j10-ring.replay'));
    const { game: before } = await playedFrom(start, part('j10-bell.replay', undefined, 'the five Kimono Girls'));
    const save = savedGame(before);
    const fight = 'advance text 6000\nbattle auto 90000\n';
    const weak = structuredClone(save);
    // One strong Pokémon that cannot last five battles.
    weak.state.party = [setupPokemon(weak.state, before.registries, 0, 'platinum:SPECIES_JOLTEON' as Id, 66, ['platinum:MOVE_THUNDERBOLT' as Id, 'platinum:MOVE_SHADOW_BALL' as Id])];
    const met: Id[] = [];
    let lost: Save | undefined;
    for (let n = 1; n <= 5 && !lost; n++) {
      const { game } = await playedFrom(weak, `until idle\n${ENTER}${fight.repeat(n)}`);
      met.splice(0, met.length, ...game.battles.filter((b) => b.kind === 'trainer').flatMap((b) => b.trainers));
      if (game.battles.at(-1)!.result === 'won') continue;
      const { game: over } = await playedFrom(weak, `until idle\n${ENTER}${fight.repeat(n)}advance text 6000\nuntil state player.zone "hgss:MAP_ECRUTEAK_POKECENTER_1F" 3000\nadvance text 6000\nuntil idle 1200`);
      lost = savedGame(over);
    }
    console.log(`the theater lost after ${met.join(', ')}`);
    expect(met.length).toBeGreaterThan(1);
    expect(met.length).toBeLessThan(5);
    expect([lost!.state.vars[THEATER], lost!.state.flags[flag('UNK_103')] ?? false]).toEqual([5, false]);
    restore(lost!, save.state.party);
    const zuki = before.registries.zones.get('hgss:MAP_ECRUTEAK_DANCE_THEATER' as Id)!.events.objects.find((o) => o.label === 'hgss:scr_seq_T27R0501_007')!;
    const again = at(lost!, 'ECRUTEAK_DANCE_THEATER', zuki.x, zuki.z + 1, 'up');
    const { game: no } = await playedFrom(again, `until idle\n${TALK}advance text 6000\n+6 press b\n+3 release b\nadvance text 6000\nuntil idle 1200`, 'arrival');
    expect(no.state.vars[THEATER]).toBe(5);
    const { game: won } = await playedFrom(again, `until idle\n${TALK}advance text 6000\n+6 press a\n+3 release a\n${fight.repeat(5)}advance text 6000\nuntil idle 1200`, 'arrival');
    expect([won.state.vars[THEATER], won.state.flags[flag('UNK_103')]]).toEqual([6, true]);
  }, 300_000);

  it('Ho-Oh caught, fled from and lost to, and what is left on the roof', async () => {
    const { game: before } = await playedFrom(savedGame(await playedEnd('j10-bell.replay')), part('j10-hooh.replay', undefined, 'the dance'));
    const save = savedGame(before);
    const party = save.state.party;
    const talk = `until idle\n${TALK}advance text 6000\n`;
    // The dance, the landing, and up to the bird.
    const met = `until idle\n${part('j10-hooh.replay', 'the dance', 'Ho-Oh')}\n${talk}`;
    const birds = (s: Save) => s.state.objects.filter((o) => o.zone === 'hgss:MAP_BELL_TOWER_ROOF').map((o) => o.localId);
    expect(birds(save)).toEqual([0, 1, 2, 3, 4]);
    // Caught: at 55, and the girls go home with the bird.
    const { game: caught } = await playedFrom(save, `${met}battle catch platinum:ITEM_MASTER_BALL 9000\nadvance text 6000\nuntil idle 6000`);
    const all = [...caught.state.party, ...caught.state.boxes.flatMap((b) => b.slots)];
    expect(all.filter((m) => m?.species === HO_OH).map((m) => m!.level)).toEqual([55]);
    expect([caught.state.flags[flag('CAUGHT_HO_OH')], caught.state.flags[flag('UNK_108')], caught.state.vars['hgss:VAR_SCENE_NEW_BARK_EAST_EXIT' as Id]]).toEqual([true, true, 3]);
    // Fled from: gone like a defeated one, as in HeartGold.
    const { game: fled } = await playedFrom(save, `${met}until battle 3000\n+0 battle run\nuntil battle end 6000\nadvance text 6000\nuntil idle 6000`);
    expect([fled.state.flags[flag('CAUGHT_HO_OH')] ?? false, fled.state.flags[flag('UNK_108')]]).toEqual([false, true]);
    for (const game of [caught, fled]) {
      const { game: later } = await playedFrom(at(savedGame(game), 'BELL_TOWER_ROOF', 15, 24, 'up'), 'until idle\n+0 press up\nuntil position 15 19 900\n+0 release up\nuntil idle 900\n+60 assert message closed', 'arrival');
      expect(birds(savedGame(later))).toEqual([]);
    }
    // Lost to: the player wakes in Ecruteak, and the bird waits where it landed; no second dance.
    const weak = structuredClone(save);
    weak.state.party = [setupPokemon(weak.state, before.registries, 0, 'platinum:SPECIES_MAGIKARP' as Id, 5, ['platinum:MOVE_SPLASH' as Id])];
    const { game: over } = await playedFrom(weak, `${met}battle auto 9000\nadvance text 6000\nuntil state player.zone "hgss:MAP_ECRUTEAK_POKECENTER_1F" 3000\nadvance text 6000\nuntil idle 1200`);
    const lost = savedGame(over);
    expect(lost.state.flags[flag('UNK_108')] ?? false).toBe(false);
    restore(lost, party);
    expect(birds(savedGame((await playedFrom(at(lost, 'BELL_TOWER_ROOF', 15, 24, 'up'), 'until idle', 'arrival')).game))).toEqual([0, 1, 2, 3, 4, 5]);
    const { game: again } = await playedFrom(at(lost, 'BELL_TOWER_ROOF', 15, 24, 'up'), `until idle\n+0 press up\nuntil position 15 17 900\n+0 release up\n${talk}battle auto 90000\nadvance text 6000\nuntil idle 1200`, 'arrival');
    expect(again.state.flags[flag('UNK_108')]).toBe(true);
  }, 300_000);

  it('a player who leaves the roof before the dance finds the girls waiting', async () => {
    const start = savedGame(await playedEnd('j10-bell.replay'));
    const { game } = await playedFrom(start, part('j10-hooh.replay', undefined, 'the dance'));
    const { game: away } = await playedFrom(at(savedGame(game), 'NEW_BARK', 695, 402, 'down'), 'until idle 600', 'arrival');
    const { x, z, facing } = game.state.player;
    const { game: back } = await playedFrom(at(savedGame(away), 'BELL_TOWER_ROOF', x, z, facing), `until idle\n${part('j10-hooh.replay', 'the dance')}`, 'arrival');
    expect(back.state.flags[flag('UNK_108')]).toBe(true);
  }, 300_000);

  it("Bell Tower's sage keeps the stairs shut until the player has the Rainbow Wing and the Clear Bell", async () => {
    for (const file of ['j8-glacier.replay', 'j9-takeover.replay', 'j10-ring.replay']) {
      const save = savedGame(await playedEnd(file));
      const { game } = await playedFrom(at(save, 'BELL_TOWER_1F', 8, 9, 'up'), `until idle\n${TALK}advance text 6000\nuntil idle 1200\n+0 press right\n+20 release right\nuntil idle 900\n+0 press up\n+20 release up\nadvance text 3000\nuntil idle 900`, 'arrival');
      console.log(file, game.state.player);
      expect(game.state.player.zone, file).toBe('hgss:MAP_BELL_TOWER_1F');
    }
  }, 300_000);

  it("the sky behind the roof is one of four by the time of day, and goes on at a wide view's sides", () => {
    const { registries } = johtoGame(1);
    const sky = registries.props.get('hgss:prop/outdoor/187' as Id)!;
    expect(Object.values(sky.animations!).map((a) => a.periods)).toEqual([['morning'], ['day'], ['twilight'], ['night', 'lateNight']]);
    expect(registries.chunks.get('hgss:chunk/445' as Id)!.props.filter((p) => p.prop === sky.id).map((p) => p.position[0])).toEqual([8, -1080, 1096]);
  });
});
