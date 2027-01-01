/** The battle's two cheats (BattleDeps.cheats) on the fixture pack: every ball catches, and experience times two or four. */
import { describe, expect, it } from 'vitest';
import { createPokemon, type Id, type Pokemon } from '@opensinnoh/core';
import { dexOf, type Battle, type BattleResult, type BattleSetup, type Cheats } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { readPack } from '../../game/test/packs.ts';
import { idle } from './controller/idle.ts';
import { createBattle } from './index.ts';

const registries = loadGamePacks([readPack('fixture')]).registries;
const dex = dexOf(registries);
const f = (n: string) => `fixture:${n}` as Id;
const mon = (species: string, level: number, more: Partial<Pokemon> = {}): Pokemon => ({ ...createPokemon(dex, { species: f(species), level, pid: 0x1234, ivs: 15, otId: 77, otName: 'Ash', otGender: 'male', ball: f('ITEM_CAPTURE_ORB') }), ...more });
const cheats = (c: Partial<Cheats>): Cheats => ({ on: true, since: '2009-03-22', ...c });

function battle(party: Pokemon[], c: Cheats | undefined, seed = 1, setup: Partial<BattleSetup> = {}): Battle {
  return createBattle({ kind: 'wild', trainers: [], wild: [{ species: f('SPECIES_SKYLET'), level: 3 }], background: null, terrain: null, time: 'day', ...setup }, {
    registries, party, seed,
    bag: { items: [], medicine: [], balls: [{ item: f('ITEM_CAPTURE_ORB'), count: 99 }], tmhms: [], berries: [], mail: [], battle_items: [], key_items: [] },
    pc: { current: { box: 0, name: 'CRATE 1' }, free: { box: 0, name: 'CRATE 1' }, metBebe: false },
    met: { zone: f('MAP_TEST'), date: '2026-01-02' },
    player: { name: 'Ash', gender: 'male', trainerId: 77, rival: 'Bo' },
    money: 3000, badges: 0, caught: [], textSpeed: 4, log: new CountingStubLog(() => {}),
    ...(c ? { cheats: c } : {}),
  });
}
/** Plays on, answering the command prompt with `command`, until it is over. */
function play(b: Battle, command: () => Parameters<Battle['choose']>[0]): BattleResult | null {
  for (let i = 0; i < 30000 && !b.done(); i++) {
    const p = b.view().prompt;
    if (p?.kind === 'command') b.choose(command());
    else if (p?.kind === 'nickname') b.choose({ kind: 'nickname', give: false });
    else if (p?.kind === 'pokedex') b.appDone({ app: 'pokedex-entry' });
    b.step(idle(b));
  }
  return b.done();
}
const BLOCKED = [...registries.texts.values()].find((t) => t.id.endsWith('_TheTrainerBlockedTheBall'))!.text;
const orb = () => ({ kind: 'item', item: f('ITEM_CAPTURE_ORB') }) as const;
const bop = () => ({ kind: 'move', slot: 0 }) as const;

describe('catch every time', () => {
  const thrown = (seed: number, c?: Cheats) => play(battle([mon('SPECIES_MOSSLET', 30)], c, seed), orb)!.ballsThrown;
  it('the first ball catches on every seed; without it some seeds need more', { timeout: 30_000 }, () => {
    const seeds = Array.from({ length: 25 }, (_, i) => i + 1);
    expect(seeds.map((s) => thrown(s, cheats({ catch: true })))).toEqual(seeds.map(() => 1));
    expect(seeds.map((s) => thrown(s)).some((n) => n! > 1)).toBe(true);
    // The other cheats change nothing of a throw.
    expect(seeds.map((s) => thrown(s, cheats({ exp: 4, shiny: true })))).toEqual(seeds.map((s) => thrown(s)));
  });
  it('a trainer still knocks the ball away', () => {
    const b = battle([mon('SPECIES_MOSSLET', 30)], cheats({ catch: true }), 1, { kind: 'trainer', trainers: [f('TRAINER_CAMPER')], wild: [] });
    const lines = new Set<string>();
    let thrown = false;
    for (let i = 0; i < 4000 && !b.done() && !lines.has(BLOCKED); i++) {
      if (!thrown && b.view().prompt?.kind === 'command') {
        b.choose(orb());
        thrown = true;
      }
      b.step(idle(b));
      if (b.view().message?.done) lines.add(b.view().message!.text);
    }
    expect([thrown, lines.has(BLOCKED), b.done()]).toEqual([true, true, null]);
  });
});

describe('experience', () => {
  const base = Math.floor((dex.species(f('SPECIES_SKYLET')).baseExp * 3) / 7);
  const lead = () => mon('SPECIES_MOSSLET', 30, { moves: [f('MOVE_BOP')], pp: [30], ppUps: [0] });
  const won = (party: Pokemon[], c?: Cheats) => {
    const before = party.map((m) => m.exp);
    const r = play(battle(party, c), bop)!;
    expect(r.outcome).toBe('won');
    return r.party.map((m, i) => m.exp - before[i]!);
  };
  it('one, two and four times what the battle gives', () => {
    expect([undefined, cheats({ catch: true }), cheats({ exp: 2 }), cheats({ exp: 4 })].map((c) => won([lead()], c)[0])).toEqual([base, base, 2 * base, 4 * base]);
  });
  it('what the Exp. Share gives to one on the bench too', () => {
    const party = () => [lead(), mon('SPECIES_EMBERKIT', 30, { heldItem: f('ITEM_SHARE_CHARM') })];
    const plain = won(party());
    expect(plain.every((n) => n > 0)).toBe(true);
    expect(won(party(), cheats({ exp: 4 }))).toEqual(plain.map((n) => 4 * n));
  });
  it('several levels at once: the moves of each come, and the evolution waits for after the battle', () => {
    const strong = { hp: 300, attack: 300, defense: 300, speed: 300, spAttack: 300, spDefense: 300 };
    const fight = (level: number, c?: Cheats) => {
      const m = mon('SPECIES_MOSSLET', level, { moves: [f('MOVE_BOP')], pp: [30], ppUps: [0], stats: strong, hp: 300 });
      const r = play(battle([m], c, 1, { wild: [{ species: f('SPECIES_SKYLET'), level: 40 }] }), bop)!;
      expect(r.outcome).toBe('won');
      return { level: r.party[0]!.level, moves: r.party[0]!.moves, leveled: r.levelled };
    };
    expect(fight(12)).toMatchObject({ level: 12, moves: [f('MOVE_BOP')] });
    expect(fight(12, cheats({ exp: 4 }))).toEqual({ level: 14, moves: [f('MOVE_BOP'), f('MOVE_BARK_SHIELD')], leveled: [0] });
    expect(fight(15, cheats({ exp: 4 }))).toEqual({ level: 16, moves: [f('MOVE_BOP'), f('MOVE_QUICK_DASH')], leveled: [0] });
  });
});
