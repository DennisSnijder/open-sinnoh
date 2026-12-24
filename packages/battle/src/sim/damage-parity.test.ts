/** The DS's damage steps and turn order, on original creatures with synthetic stats (docs/research/battle-parity.md). */
import type { Battle, Pokemon } from '@pkmn/sim';
import { describe, expect, it } from 'vitest';
import { damageRolls } from '../controller/parity-fixture.ts';
import { set, start } from './parity-fixture.ts';

/** The damage of each roll 0–15 (the highest first), with the attacker's and defender's types. */
function rolls(battle: Battle, move: string, types: [string[], string[]], crit = false) {
  const [a, d] = [battle.p1.active[0]!, battle.p2.active[0]!];
  a.types = types[0];
  d.types = types[1];
  if (!crit) return damageRolls(battle, a, d, move);
  const { random } = battle;
  try {
    return Array.from({ length: 16 }, (_, roll) => {
      battle.random = () => roll;
      const active = battle.dex.getActiveMove(move);
      active.willCrit = true;
      return battle.actions.getDamage(a, d, active, true) as number;
    });
  } finally {
    battle.random = random;
  }
}
const range = (r: number[]) => [Math.min(...r), Math.max(...r)];
const NORMAL = ['Normal'];
const one = (ability = '', item = '') => start([set(['tackle'], ability, item)]);

describe('damage steps', () => {
  it('each step of the type chart is cut to a whole number', () => {
    for (const types of [['Water', 'Ground'], ['Ground', 'Water']]) {
      expect([...new Set(rolls(one(), 'watergun', [['Water'], types]))].sort()).toEqual([24, 26, 28]);
    }
  });

  it('the 3/4 of a spread move is cut, not rounded', () => {
    const battle = start([set(['surf']), set(['splash'])], [set(['splash']), set(['splash'])], 'doubles');
    battle.p1.active[0]!.storedStats.spa = 13;
    expect(range(rolls(battle, 'surf', [['Water'], NORMAL]))).toEqual([6, 7]);
  });

  it('Sniper makes a critical hit ×3 before the roll', () => {
    expect(rolls(one('Sniper'), 'tackle', [['Water'], NORMAL], true)).toEqual([51, 50, 49, 49, 48, 48, 47, 47, 46, 46, 45, 45, 44, 44, 43, 43]);
    expect(rolls(one(), 'tackle', [['Water'], NORMAL], true)[0]).toBe(34);
  });

  it('Flash Fire comes after Light Screen, each cut', () => {
    const battle = one('Flash Fire');
    battle.p1.active[0]!.addVolatile('flashfire');
    battle.p2.addSideCondition('lightscreen', battle.p2.active[0]!);
    expect(range(rolls(battle, 'ember', [['Fire'], NORMAL]))).toEqual([16, 21]);
  });

  it('the Metronome item stops at ×2', () => {
    const battle = one('', 'Metronome');
    battle.p1.active[0]!.volatiles['metronome']!.numConsecutive = 11;
    expect(range(rolls(battle, 'tackle', [['Water'], NORMAL]))).toEqual([28, 34]);
  });

  it('Life Orb, Expert Belt, Filter, Tinted Lens and Adaptability', () => {
    // Water Gun's best roll is 19 before the bonuses; Fire takes it twofold, Grass half.
    const top = (ability: string, item: string, defending: string, foe = '') => rolls(start([set(['watergun'], ability, item)], [set(['splash'], foe)]), 'watergun', [['Water'], [defending]])[0];
    expect(top('', '', 'Normal')).toBe(28); // 19 → 28
    expect(top('', 'Life Orb', 'Normal')).toBe(36); // 24 → 36
    expect(top('Adaptability', '', 'Normal')).toBe(38);
    expect(top('', 'Expert Belt', 'Fire')).toBe(67); // 56 → 67
    expect(top('', '', 'Fire', 'Filter')).toBe(42);
    expect(top('', 'Expert Belt', 'Fire', 'Solid Rock')).toBe(50); // 42 → 50
    expect(top('Tinted Lens', '', 'Grass')).toBe(28);
  });
});

/** A double battle: Rock Slide from p1a at two foes, the first in the first slot. */
function rockSlide(first: Partial<Pokemon>, second: Partial<Pokemon>, item = '') {
  const battle = start([set(['rockslide']), set(['splash'])], [set(['splash', 'endure'], '', item), set(['splash'])], 'doubles');
  battle.randomChance = (n, of) => n > of / 2; // it hits, and never critically
  for (const p of battle.getAllActive()) p.types = ['Water'];
  Object.assign(battle.p2.active[0]!, first);
  Object.assign(battle.p2.active[1]!, second);
  return battle;
}
const hits = (battle: Battle) => battle.log.filter((l) => l.startsWith('|-damage|')).map((l) => l.split('|')[2]!.slice(0, 3));
const stats = (spe: number) => ({ atk: 100, def: 100, spa: 100, spd: 100, spe });

describe('order', () => {
  it('a spread move hits the fastest target first, and full on once that one is out', () => {
    // Rock Slide: 75 power, 35 before the bonuses; 3/4 of 33 is 24.
    const battle = rockSlide({ storedStats: stats(30) }, { storedStats: stats(90), hp: 1 });
    battle.makeChoices('move 1, move 1', 'move 1, move 1');
    expect(hits(battle)[0]).toBe('p2b');
    expect(160 - battle.p2.active[0]!.hp).toBeGreaterThanOrEqual(29);
  });

  it('a target that Focus Sash or Endure keeps at 1 HP still counts', () => {
    for (const [item, choice, hp] of [['Focus Sash', 'move 1, move 1', 20], ['', 'move 2, move 1', 5]] as const) {
      const battle = rockSlide({ storedStats: stats(90), hp, maxhp: item ? hp : 160 }, { storedStats: stats(30) }, item);
      battle.makeChoices('move 1, move 1', choice);
      expect(battle.p2.active[0]!.hp).toBe(1);
      expect(160 - battle.p2.active[1]!.hp).toBeLessThanOrEqual(26);
    }
  });

  it('two Stall or two Lagging Tail holders: the slower goes first, in Trick Room too', () => {
    for (const [ability, item] of [['Stall', ''], ['', 'Lagging Tail']] as const) {
      for (const trickRoom of [false, true]) {
        const battle = start([set(['nightshade'], ability, item)], [set(['nightshade'], ability, item)]);
        if (trickRoom) battle.field.addPseudoWeather('trickroom', battle.p1.active[0]!);
        for (const p of battle.getAllActive()) {
          p.types = ['Water'];
          p.hp = 1;
        }
        battle.makeChoices('move 1', 'move 1');
        expect(battle.p1.active[0]!.hp).toBe(0);
        expect(battle.p2.active[0]!.hp).toBe(1);
      }
    }
  });

  it('equally fast battlers: one has all its end-of-turn effects before the other', () => {
    const outcomes = new Set<string>();
    for (let seed = 0; seed < 12; seed++) {
      const battle = start([set(['splash'], '', 'Leftovers'), set(['splash'])], [set(['splash'])]);
      battle.resetRNG(`sodium,${String(seed).padStart(32, '0')}` as never);
      const [a, b] = [battle.p1.active[0]!, battle.p2.active[0]!];
      a.types = b.types = ['Water'];
      b.storedStats.spe = 100;
      a.setStatus('psn');
      b.addVolatile('leechseed', a);
      a.hp = 1;
      battle.makeChoices('move 1', 'move 1');
      outcomes.add(`${a.hp}/${b.hp}`);
    }
    // 1 + 10 − 20 poison: out before the seed heals it; or seeded first, 1 + 20 + 10 − 20.
    expect(outcomes).toEqual(new Set(['0/160', '11/140']));
  });
});
