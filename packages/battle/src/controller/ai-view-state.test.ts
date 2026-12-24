/** The AI view over a live sim: what the DS's battler data says after moves, trades and turns (original fixtures). */
import { describe, expect, it } from 'vitest';
import { Dex as SimDex, type Battle as SimBattle } from '@pkmn/sim';
import type { Registries } from '@opensinnoh/contracts';
import { BATTLE_TYPE, MOVE_EFFECT, MOVE_STATUS } from '../ai/constants.ts';
import { createAiMemory } from '../ai/memory.ts';
import { PASS_MOVE, simData } from '../sim/dex.ts';
import { set } from '../sim/parity-fixture.ts';
import { createAiView } from './ai-view.ts';
import { f, mon, registries as base } from './parity-fixture.ts';

const gen4 = SimDex.forGen(4);
const bop = base.moves.get(f('MOVE_BOP'))!;
const moves = new Map(base.moves);
for (const name of ['TACKLE', 'PERISH_SONG', 'PROTECT', 'THUNDER_WAVE', 'LOCK_ON', 'YAWN', 'FUTURE_SIGHT', 'WATER_SPORT', 'SPIKES', 'METRONOME']) {
  const m = gen4.moves.get(name.replaceAll('_', ''));
  moves.set(f(`MOVE_${name}`), { ...bop, id: f(`MOVE_${name}`), name: m.name, sourceIndex: m.num, type: f(`TYPE_${m.type.toUpperCase()}`), power: m.basePower, accuracy: m.accuracy === true ? 0 : m.accuracy, pp: m.pp, priority: m.priority, category: m.category.toLowerCase() as 'status', target: 'SINGLE_TARGET' });
}
const items = new Map(base.items).set(f('ITEM_LEFTOVERS'), { ...base.items.get(f('ITEM_TONIC'))!, id: f('ITEM_LEFTOVERS'), sourceIndex: 234 });
const template = [...base.abilities.values()][0]!;
const abilities = new Map(base.abilities);
for (const [i, name] of ['INSOMNIA', 'NO_GUARD', 'WONDER_GUARD', 'LEVITATE'].entries()) abilities.set(f(`ABILITY_${name}`), { ...template, id: f(`ABILITY_${name}`), sourceIndex: 700 + i });
const row = (type: string, on: string, multiplier: number) => [f(`TYPE_${type}`), { ...base.types.get(f(`TYPE_${type}`))!, matchups: [{ type: f(`TYPE_${on}`), multiplier, foresight: false }] }] as const;
const types = new Map([...base.types, row('WATER', 'FIRE', 20), row('GROUND', 'FLYING', 0)]);
const registries: Registries = { ...base, moves, items, abilities, types };
const data = simData(registries, { stub() {} });
const num = (name: string) => registries.moves.get(f(`MOVE_${name}`))!.sourceIndex!;
const ability = (name: string) => registries.abilities.get(f(`ABILITY_${name}`))!.sourceIndex!;

/** A singles battle with the player first (Speed 100 against 50); `turns` counts as the controller's totalTurns does. */
function start(p1 = [set(['splash'])], p2 = [set(['splash'])]) {
  const sim = data.createBattle('trainer', 'singles', { seed: 'sodium,00000000000000000000000000000000', strictChoices: true });
  sim.setPlayer('p1', { team: p1 } as never);
  sim.setPlayer('p2', { team: p2 } as never);
  for (const p of sim.getAllPokemon()) {
    p.hp = p.maxhp = p.baseMaxhp = 160;
    p.storedStats = { atk: 100, def: 100, spa: 100, spd: 100, spe: p.side.n === 0 ? 100 : 50 };
    p.speed = p.storedStats.spe;
  }
  return sim;
}
const view = (sim: SimBattle) => createAiView(registries, {
  battleType: BATTLE_TYPE.TRAINER, totalTurns: sim.turn - 1, memory: createAiMemory(1, []), rng: { next: () => 0 }, sim,
  sides: sim.sides.slice(0, 2).map((s) => ({ party: s.pokemon.map(() => mon('SNORLAX')), sims: [...s.pokemon], active: s.pokemon.indexOf(s.active[0]!) })),
  packMove: (id) => data.packMove(id), packItem: (id) => data.packItem(id), speedRand: [1, 1, 1, 1], powerMul: 10,
});
const ids = (...n: string[]) => n.map((x) => x.replaceAll('_', '').toLowerCase());

describe('AI view: turn counts', () => {
  it('a battler came in on the turn of its first command: a lead at 0, a switch-in at the turn after', () => {
    const sim = start([set(['splash'])], [set(['splash']), set(['splash'])]);
    const since = (b: number) => view(sim).totalTurns - view(sim).battler(b).switchInTurn;
    expect([since(0), since(1)]).toEqual([0, 0]);
    sim.makeChoices('move 1', 'move 1');
    expect([since(0), since(1)]).toEqual([1, 1]);
    sim.makeChoices('move 1', 'switch 2');
    expect([since(0), since(1)]).toEqual([2, 0]);
  });

  it('Perish Song reads 0 on the last command before the faint, as the switch check asks', () => {
    const sim = start([set(ids('PERISH_SONG', 'SPLASH'))]);
    sim.makeChoices('move 1', 'move 1');
    const counts = [];
    for (;;) {
      expect(view(sim).battler(1).moveEffects & MOVE_EFFECT.PERISH_SONG).toBeTruthy();
      counts.push(view(sim).battler(1).perishSongTurns);
      sim.makeChoices('move 2', 'move 1');
      if (sim.p2.active[0]!.fainted) break;
    }
    expect(counts).toEqual([2, 1, 0]);
  });

  it('Protect used in a row counts up to 3', () => {
    const sim = start([set(['splash'])], [set(['protect'])]);
    sim.random = () => 0;
    sim.randomChance = () => true;
    const counts = [];
    for (let i = 0; i < 4; i++) {
      sim.makeChoices('move 1', 'move 1');
      counts.push(view(sim).battler(1).protectSuccessTurns);
    }
    expect(counts).toEqual([1, 2, 3, 3]);
    expect(view(sim).protectMove(1)).toBe(num('PROTECT'));
  });
});

describe('AI view: the battler as it is now', () => {
  it('ability, types, species and item follow the battle, not the party', () => {
    const sim = start([set(ids('TRANSFORM'), 'Insomnia')], [set(ids('SPLASH'), 'Levitate')]);
    const [a, b] = [sim.p1.active[0]!, sim.p2.active[0]!];
    b.setType(['Fire', 'Flying']);
    b.setAbility('noguard');
    b.setItem('leftovers');
    const foe = view(sim).battler(1);
    expect([foe.ability, foe.heldItem]).toEqual([ability('NO_GUARD'), 234]);
    expect(foe.types).toEqual([10, 2]);
    expect(view(sim).party(1)[0]!.heldItem).toBe(234);
    sim.makeChoices('move 1', 'move 1');
    const copy = view(sim).battler(0);
    expect([copy.species, copy.types, copy.ability, copy.heldItem]).toEqual([b.species.num, [10, 2], ability('NO_GUARD'), 0]);
    a.setType('Ghost');
    expect(view(sim).battler(0).types).toEqual([7, 7]);
  });

  it('Lock-On marks its target, Yawn the drowsy battler, Future Sight the side it will hit', () => {
    const LOCK_ON = 0b11 << 3, YAWN = 0b11 << 11, FUTURE_SIGHT = 1 << 4;
    const effects = (move: string) => {
      const sim = start([set(ids(move))]);
      sim.makeChoices('move 1', 'move 1');
      const v = view(sim);
      return [v.battler(0).moveEffects, v.battler(1).moveEffects, v.sideConditions(0), v.sideConditions(1)];
    };
    expect(effects('LOCK_ON').map((x, i) => (i < 2 ? !!(x & LOCK_ON) : 0))).toEqual([false, true, 0, 0]);
    expect(effects('YAWN').map((x, i) => (i < 2 ? !!(x & YAWN) : 0))).toEqual([false, true, 0, 0]);
    expect(effects('FUTURE_SIGHT').slice(2).map((x) => !!(x & FUTURE_SIGHT))).toEqual([false, true]);
  });

  it('a move of power 0 is never super effective (it would keep the battler from switching)', () => {
    const sim = start();
    sim.p2.active[0]!.setType(['Fire', 'Flying']);
    const flags = (move: string) => view(sim).applyTypeChart(num(move), 0, 0, 1, 0, false).flags;
    expect(flags('WATER_GUN')).toBe(MOVE_STATUS.SUPER_EFFECTIVE);
    expect(flags('WATER_SPORT')).toBe(0);
    expect(flags('SPIKES')).toBe(MOVE_STATUS.INEFFECTIVE);
  });
});

describe('AI view: move memory', () => {
  it('the last hit counts only when it came after the battler\'s own action, a miss or a status move included', () => {
    const sim = start([set(ids('TACKLE', 'THUNDER_WAVE'))], [set(ids('TACKLE'))]);
    sim.makeChoices('move 1', 'move 1');
    // The player moved first: the foe's own move forgot the hit, and the player has the foe's.
    expect(view(sim).lastHitBy(1)).toEqual({ move: 0, battler: 0xff });
    expect(view(sim).lastHitBy(0)).toEqual({ move: num('TACKLE'), battler: 1 });
    sim.p2.active[0]!.storedStats.spe = sim.p2.active[0]!.speed = 200;
    sim.makeChoices('move 1', 'move 1');
    expect(view(sim).lastHitBy(1)).toEqual({ move: num('TACKLE'), battler: 0 });
    sim.makeChoices('move 2', 'move 1');
    expect(view(sim).lastHitBy(1)).toEqual({ move: num('THUNDER_WAVE'), battler: 0 });
  });

  it('a switch-in remembers nothing, and an item turn ends the battler\'s action', () => {
    const sim = start([set(ids('TACKLE'))], [set(ids('SPLASH')), set(ids('SPLASH'))]);
    const [foe] = sim.p2.active;
    foe!.storedStats.spe = foe!.speed = 200;
    sim.makeChoices('move 1', 'move 1');
    foe!.moveSlots.push({ ...foe!.moveSlots[0]!, id: PASS_MOVE as never, move: 'OpenSinnoh Pass' });
    sim.p1.active[0]!.setStatus('slp');
    sim.p1.active[0]!.statusState.time = sim.p1.active[0]!.statusState.startTime = 4;
    sim.makeChoices('move 1', 'move 2');
    expect(view(sim).lastHitBy(1).move).toBe(0);
    expect(view(sim).previousMove(1)).toBe(num('SPLASH'));
    sim.makeChoices('move 1', 'switch 2');
    expect(view(sim).previousMove(1)).toBe(0);
  });

  it('a turn lost to sleep leaves no previous move; a called move leaves its caller', () => {
    const sim = start([set(ids('METRONOME'))]);
    const me = sim.p1.active[0]!;
    sim.makeChoices('move 1', 'move 1');
    expect(view(sim).previousMove(0)).toBe(num('METRONOME'));
    me.setStatus('slp');
    me.statusState.time = me.statusState.startTime = 4;
    sim.makeChoices('move 1', 'move 1');
    expect(view(sim).previousMove(0)).toBe(0);
  });
});

