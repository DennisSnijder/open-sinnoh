/**
 * The comfort options on the real ROM (OPENSINNOH_NDS_ROM), all off unless the player turns them on:
 * - HMs without teaching them (`fieldHms`): the systems replays of the field HMs with the HM in the bag and a party that
 *   does not know it, by A in the field (Defog from the party menu) and Fly from the party's menu; the same places without
 *   the HM, without the badge and with the option off.
 * - a new move in an HM move's place (`forgetHms`): each of the eight, while that HM is in the bag.
 * - experience for a catch (`catchExp`): a level and the evolution after the battle, and none in the Safari Game.
 * - experience for the whole team (`expAll`): one that only watched gains too.
 * - the level cap (`levelCap`): the Gym Leaders' and the Champion's best by the badges, and a Rare Candy at it.
 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '@opensinnoh/battle';
import { keepsHmMove, levelCap, type DeviceOptions, type PartyView } from '@opensinnoh/contracts';
import { CountingStubLog, createGame, gameDriver, memoryDevice } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { DETERMINISM, runReplay } from '../replay.ts';
import { resolveReplay } from '../rom-replays/sys-replays.ts';
import { ROM, romPacks, romSlice } from '../rom.ts';

const HMS = ['CUT', 'FLY', 'SURF', 'STRENGTH', 'DEFOG', 'ROCK_SMASH', 'WATERFALL', 'ROCK_CLIMB'];
/** A on what the player faces, and YES. */
const ASK = '+0 press a\n+1 release a\nadvance text\nuntil yesno\n+0 press a\n+1 release a\nadvance text';
/** A replay with each HM of its party in the bag and no longer in a Pokémon's moves, used by A instead of from the menu. */
const untaught = (text: string) =>
  text
    .replace('from cp4.replay', 'give badge platinum:BADGE_ID_COAL\nparty 0 platinum:SPECIES_PIPLUP 20 platinum:MOVE_POUND')
    .replace(/^party .*$/gm, (line) => {
      const known = HMS.filter((m) => line.includes(` platinum:MOVE_${m}`));
      const rest = known.reduce((l, m) => l.replace(` platinum:MOVE_${m}`, ''), line);
      return [...known.map((m) => `give item platinum:ITEM_HM0${HMS.indexOf(m) + 1}`), /MOVE_/.test(rest) ? rest : `${rest} platinum:MOVE_TACKLE`].join('\n');
    })
    .replace(/^\+0 field move \d platinum:MOVE_(?!DEFOG).*\nadvance text$/gm, ASK);

async function play(text: string, options: Partial<DeviceOptions>, name = 'comforts') {
  const game = createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), device: memoryDevice(options), now: () => '2026-01-01T00:00:00.000Z' });
  const resolve = (file: string, base?: string) => {
    const r = resolveReplay(file, base);
    return { name: r.name, text: untaught(r.text) };
  };
  const result = await runReplay(gameDriver(game), untaught(text), { registries: game.registries, seed: 1, name, resolve });
  return { game, result };
}
const passed = { ok: true, determinism: DETERMINISM, roundTrip: 'identical' };

describe.skipIf(!ROM)("a new move in an HM move's place (OPENSINNOH_NDS_ROM)", () => {
  it.each(HMS)('%s goes only with the option on and its HM in the bag', async (name) => {
    const { game } = await play('', {});
    const held = { bag: { tmhms: [{ item: `platinum:ITEM_HM0${HMS.indexOf(name) + 1}` as const, count: 1 }] } };
    const keeps = (bag: typeof held | { bag: Record<string, never> }, on: boolean) => keepsHmMove(game.registries, bag, `platinum:MOVE_${name}`, on);
    expect([keeps(held, true), keeps({ bag: {} }, true), keeps(held, false)]).toEqual([false, true, true]);
  });
});

describe.skipIf(!ROM)('HMs without teaching them (OPENSINNOH_NDS_ROM)', () => {
  const REPLAYS = ['sys-surf', 'sys-cut', 'sys-rock-smash', 'sys-strength', 'sys-waterfall', 'sys-rock-climb', 'sys-fog-defog'].map((name) => `${name}.replay`);
  it.each(REPLAYS)('%s plays to its end with the HM and its badge, and not with the option off', async (file) => {
    const { text, name } = resolveReplay(file, '');
    const on = (await play(text, { fieldHms: 0 }, name)).result;
    expect(on.error).toBeUndefined();
    expect(on).toMatchObject(passed);
    const off = (await play(text, {}, name)).result;
    expect(off.error).toMatch(/yesno|does not know|message/);
  }, 120_000);

  it('A at the water or a tree does as on the DS without the HM or without the badge', async () => {
    const places = [
      ['FEN', 'HM03', 'set var platinum:VAR_LAKE_VERITY_PROF_ROWAN_STATE 1\nset flag platinum:FLAG_HIDE_LAKE_VERITY_TEAM_GALACTIC true\nwarp platinum:MAP_HEADER_LAKE_VERITY 50 36 left'],
      ['FOREST', 'HM01', 'warp platinum:MAP_HEADER_ROUTE_204_NORTH 181 679 up'],
    ] as const;
    for (const [badge, hm, at] of places) {
      const asks = async (b: boolean, h: boolean, fieldHms: number) => {
        const setUp = `${b ? `give badge platinum:BADGE_ID_${badge}\n` : ''}${h ? `give item platinum:ITEM_${hm}\n` : ''}party 0 platinum:SPECIES_BIBAREL 30 platinum:MOVE_TACKLE\n${at}\nuntil idle\n`;
        const { error } = (await play(`${setUp}${ASK.replace('until yesno', 'until yesno 200')}\nuntil idle\n`, { fieldHms })).result;
        if (error) expect(error).toContain('until yesno');
        return !error;
      };
      const seen = [];
      for (const [b, h, option] of [[true, true, 0], [true, false, 0], [false, true, 0], [true, true, 1]] as const) seen.push(await asks(b, h, option));
      expect(seen, hm).toEqual([true, false, false, false]);
    }
  }, 120_000);

  it('FLY stands in the party menu of a Pokémon that could learn it, where it works, and flies', async () => {
    const at = (place: string) => `give badge platinum:BADGE_ID_COBBLE\nparty 0 platinum:SPECIES_PIPLUP 20 platinum:MOVE_POUND\nparty 1 platinum:SPECIES_STARAPTOR 40 platinum:MOVE_FLY\nset flag platinum:FLAG_FIRST_ARRIVAL_JUBILIFE_CITY true\nwarp platinum:MAP_HEADER_${place}\nuntil idle\n+1 press x\n+1 release x\nuntil app start-menu\n+1 tap entry:0\n`;
    const menu = async (place: string, slot: number, fieldHms = 0) => {
      const { game, result } = await play(`${at(place)}+1 tap slot:${slot}\n+5 assert app party\n`, { fieldHms });
      expect(result.error).toBeUndefined();
      return (game.app() as PartyView).menu!.entries.length;
    };
    const outside = 'OREBURGH_CITY 303 757 up';
    // SUMMARY, SWITCH, ITEM, CANCEL, and FLY.
    expect([await menu(outside, 0), await menu(outside, 1), await menu('OREBURGH_CITY_POKECENTER_1F 8 6 up', 1), await menu(outside, 1, 1)]).toEqual([4, 5, 4, 4]);
    const { result } = await play(`${at(outside)}+1 tap slot:1\n+1 tap menu:1\nuntil app town-map\n+20 tap town:7\nuntil app none\nuntil idle 600\n+0 assert position platinum:MAP_HEADER_JUBILIFE_CITY 180 777\n`, { fieldHms: 0 });
    expect(result.error).toBeUndefined();
    expect(result).toMatchObject(passed);
  }, 120_000);
});

describe.skipIf(!ROM)('experience for a catch (OPENSINNOH_NDS_ROM)', () => {
  /** m2-evolve with the wild Pokémon caught instead of beaten: Piplup, one point short of level 16, evolves into Prinplup. */
  const caught = resolveReplay('m2-evolve.replay', '').text.replace('battle auto 3000', 'battle catch platinum:ITEM_MASTER_BALL 6000').replace('wild * won', 'wild * caught').replace('warp ', 'give item platinum:ITEM_MASTER_BALL\nwarp ');
  it('levels up and evolves after the battle, as from a win', async () => {
    const { game, result } = await play(caught, { catchExp: 0 });
    expect(result.error).toBeUndefined();
    expect(result).toMatchObject(passed);
    expect(game.state.party).toHaveLength(2);
  }, 120_000);
  it('off, the catch gives nothing', async () => {
    const { game, result } = await play(caught.slice(0, caught.indexOf('+0 assert app evolution')), {});
    expect(result.error).toBeUndefined();
    expect(game.state.party.map((m) => m.exp)[0]).toBe(2534);
  }, 120_000);
  it('nor does one in the Safari Game with it on', async () => {
    const { text, name } = resolveReplay('sys-safari-battle.replay', '');
    const ends = [];
    for (const catchExp of [0, 1]) {
      const { game, result } = await play(text, { catchExp }, name);
      expect(result.error).toBeUndefined();
      ends.push(game.state.party);
    }
    expect(ends[0]).toEqual(ends[1]);
  }, 240_000);
});

describe.skipIf(!ROM)('the level cap (OPENSINNOH_NDS_ROM)', () => {
  it("is the best of the next Gym Leader, by the number of badges, then the Champion's, then none", async () => {
    const { game } = await play('', {});
    const [journal] = [...game.registries.newGame.values()].map((n) => n.journal!);
    const badges = journal!.gyms.map((g) => g.badge);
    const cap = (n: number, total = 0) => levelCap(game.registries, { badges: badges.slice(0, n), hallOfFame: { total, entries: [] } });
    expect(Array.from({ length: 9 }, (_, n) => cap(n))).toEqual([14, 22, 26, 32, 37, 41, 44, 50, 62]);
    expect(cap(8, 1)).toBeUndefined();
  });

  it('a Rare Candy has no effect at it', async () => {
    // Piplup at level 15: past Roark's 14, and under Gardenia's 22 with the first badge.
    const candy = resolveReplay('svc-rare-candy.replay', '').text;
    const used = candy.slice(0, candy.indexOf('+1 assert state party[0].level 16'));
    const after = async (text: string, levelCap: number) => {
      const { game, result } = await play(text, { levelCap }, 'rare-candy');
      expect(result.error).toBeUndefined();
      return [game.state.party[0]!.level, game.state.bag.medicine?.length ?? 0];
    };
    expect(await after(used, 1)).toEqual([16, 0]);
    expect(await after(used, 0)).toEqual([15, 1]);
    expect(await after(`give badge platinum:BADGE_ID_COAL\n${used}`, 0)).toEqual([16, 0]);
  }, 120_000);
});

describe.skipIf(!ROM)('experience for the whole team (OPENSINNOH_NDS_ROM)', () => {
  it('one that only watched gains half, and both options off is the DS', async () => {
    const text = resolveReplay('m2-evolve.replay', '').text;
    const fight = text.slice(0, text.indexOf('+0 assert app evolution')).replace(/^(party 0 .*)$/m, '$1\nparty 1 platinum:SPECIES_STARLY 5 platinum:MOVE_TACKLE');
    const gained = async (expAll: number) => {
      const { game, result } = await play(fight, { expAll });
      expect(result.error).toBeUndefined();
      return game.state.party.map((m) => m.exp);
    };
    const [off, on] = [await gained(1), await gained(0)];
    expect(on[0]).toBe(off[0]);
    expect(on[1]).toBeGreaterThan(off[1]!);
  }, 120_000);
});
