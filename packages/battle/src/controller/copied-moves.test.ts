/** Experience and a new move for a Pokémon with copied moves (decomp BattleSystem_ReloadPokemon, battle_party.c), on the parity fixture. */
import { describe, expect, it } from 'vitest';
import type { BattleDeps } from '@opensinnoh/contracts';
import type { Pokemon } from '@opensinnoh/core';
import { battle, dex, f, mon, registries, untilPrompt, type Harness } from './parity-fixture.ts';

const OWN = ['TRANSFORM', 'QUICK_ATTACK', 'WATER_GUN', 'HAIL'];
/** Knows `OWN`; `short` Exp. Points from the next level, where Synthesis waits. */
function lead(short: number | null): Pokemon {
  const m = mon('PIKACHU', 50, 'TRANSFORM');
  m.moves = OWN.map((n) => f(`MOVE_${n}`));
  m.pp = [10, 11, 12, 5];
  m.ppUps = [0, 0, 0, 0];
  if (short !== null) m.exp = dex.expTable(dex.species(m.species).growthRate)[51]! - short;
  return m;
}
const learnset = [{ level: 1, move: f('MOVE_SPLASH') }, { level: 51, move: f('MOVE_SYNTHESIS') }];
const reg = { ...registries, species: new Map([...registries.species, [f('SPECIES_PIKACHU'), { ...registries.species.get(f('SPECIES_PIKACHU'))!, learnset }]]) } as typeof registries;
const HM = { ...registries.items.get(f('ITEM_LESSON_DIG'))!, id: f('ITEM_HM01'), tm: f('MOVE_WATER_GUN'), sourceIndex: 960 };
const hmReg = { ...reg, items: new Map([...reg.items, [HM.id, HM]]) } as typeof registries;

const own = (b: Harness) => b.sim.p1.active[0]!;

/** The first foe falls to a hit while a second waits, so the battle goes on after the experience. */
function beat(b: Harness, slot = 0): string[] {
  const foe = b.sim.p2.active[0]!;
  foe.hp = 1;
  b.choose({ kind: 'move', slot });
  return untilPrompt(b);
}

function start(m: Pokemon, r = reg, deps: Partial<BattleDeps> = {}): Harness {
  const trainer = registries.trainers.values().next().value!;
  const foe = { ...trainer, id: f('TRAINER_COPIES'), items: [], double: false, party: ['MAGIKARP', 'MAGIKARP'].map((n) => ({ ...trainer.party[0]!, species: f(`SPECIES_${n}`), level: 5, moves: [f('MOVE_SPLASH')], item: undefined })) };
  const withFoe = { ...r, trainers: new Map([...r.trainers, [foe.id, foe]]) } as typeof registries;
  const b = battle([m], { kind: 'trainer', trainers: [foe.id], wild: [] }, withFoe, 2, deps);
  untilPrompt(b);
  return b;
}

/** Copies Squirtle-like stats and Seismic Toss, as Transform leaves them. */
function transformed(b: Harness): void {
  const sim = own(b);
  const toss = b.sim.dex.moves.get('seismictoss');
  sim.transformed = true;
  sim.storedStats = { atk: 7, def: 8, spa: 9, spd: 10, spe: 200 };
  sim.moveSlots = [{ move: toss.name, id: toss.id, pp: 5, maxpp: 5, target: toss.target, disabled: false, disabledSource: '', used: false }];
}

describe('Exp. Points for a Pokémon with copied moves', () => {
  it('without a level it keeps Transform: the copied stats and moves', () => {
    const b = start(lead(null));
    transformed(b);
    beat(b);
    expect(b.sim.p2.active[0]!.hp).toBeGreaterThan(1);
    expect(own(b).storedStats).toEqual({ atk: 7, def: 8, spa: 9, spd: 10, spe: 200 });
    expect(own(b).moveSlots.map((m) => m.id)).toEqual(['seismictoss']);
  });

  it('a level-up gives it its own stats back, and the copied moves stay (BattleSystem_ReloadPokemon)', () => {
    const b = start(lead(1));
    transformed(b);
    beat(b);
    b.choose({ kind: 'answer', yes: false });
    untilPrompt(b);
    b.choose({ kind: 'answer', yes: true });
    untilPrompt(b);
    const party = b.teams[0]!.party[0]!;
    expect(party.level).toBe(51);
    expect(own(b).storedStats).toEqual({ atk: party.stats.attack, def: party.stats.defense, spa: party.stats.spAttack, spd: party.stats.spDefense, spe: party.stats.speed });
    expect(own(b).moveSlots.map((m) => m.id)).toEqual(['seismictoss']);
  });

  it('a level-up keeps the move Mimic copied', () => {
    const b = start(lead(1));
    const toss = b.sim.dex.moves.get('seismictoss');
    own(b).moveSlots[0] = { move: toss.name, id: toss.id, pp: 5, maxpp: 20, disabled: false, used: false, virtual: true };
    beat(b);
    b.choose({ kind: 'answer', yes: false });
    untilPrompt(b);
    b.choose({ kind: 'answer', yes: true });
    untilPrompt(b);
    expect(own(b).moveSlots.map((m) => m.id)).toEqual(['seismictoss', 'quickattack', 'watergun', 'hail']);
  });

  it('the forget screen lists its own moves, and forgets the one picked', () => {
    const b = start(lead(1));
    transformed(b);
    beat(b);
    b.choose({ kind: 'answer', yes: true });
    untilPrompt(b);
    const p = b.view().prompt;
    expect(p?.kind === 'learn' && p.moves.map((m) => m.move)).toEqual(OWN.map((n) => f(`MOVE_${n}`)));
    expect(p?.kind === 'learn' && p.moves.map((m) => m.pp)).toEqual([10, 11, 12, 5]);
    b.choose({ kind: 'forget', slot: 1 });
    untilPrompt(b);
    expect(b.teams[0]!.party[0]!.moves).toEqual(['TRANSFORM', 'SYNTHESIS', 'WATER_GUN', 'HAIL'].map((n) => f(`MOVE_${n}`)));
  });

  it("an HM's move is not forgotten: it says so and asks again (CheckSelectedMoveIsHM)", () => {
    const b = start(lead(1), hmReg);
    beat(b, 1);
    b.choose({ kind: 'answer', yes: true });
    untilPrompt(b);
    b.choose({ kind: 'forget', slot: 2 });
    const said = untilPrompt(b);
    expect(said[0]).toBe(reg.texts.get(f('PokemonSummary_Text_HmMovesCantBeForgotten'))!.text.replaceAll('{clear}', '\n'));
    expect(b.view().prompt).toMatchObject({ kind: 'learn' });
    b.choose({ kind: 'forget', slot: 3 });
    untilPrompt(b);
    expect(b.teams[0]!.party[0]!.moves).toEqual(['TRANSFORM', 'QUICK_ATTACK', 'WATER_GUN', 'SYNTHESIS'].map((n) => f(`MOVE_${n}`)));
  });

  it("with the option (BattleDeps.forgetHms) a new move takes an HM move's place, while that HM is in the bag", () => {
    for (const held of [true, false]) {
      const b = start(lead(1), hmReg, { forgetHms: true, ...(held ? { bag: { tmhms: [{ item: HM.id, count: 1 }] } } : {}) });
      beat(b, 1);
      b.choose({ kind: 'answer', yes: true });
      untilPrompt(b);
      b.choose({ kind: 'forget', slot: 2 });
      untilPrompt(b);
      expect(b.teams[0]!.party[0]!.moves[2]).toBe(f(held ? 'MOVE_SYNTHESIS' : 'MOVE_WATER_GUN'));
      expect(b.view().prompt?.kind === 'learn').toBe(!held);
    }
  });
});
