import { expect, it } from 'vitest';
import { set, start } from './parity-fixture.ts';

it('each hit of Beat Up is by its own party member’s level (BtlCmd_BeatUp)', () => {
  const b = start([set(['beatup']), { ...set(['splash']), level: 5 }, { ...set(['splash']), level: 60 }]);
  // Hits, as hard as it can, and never critically.
  b.randomizer = (n: number) => n;
  b.randomChance = (n, d) => n === d;
  const { atk, def } = b.p1.active[0]!.species.baseStats;
  const hit = (level: number) => Math.floor(Math.floor((atk * 10 * (Math.floor((level * 2) / 5) + 2)) / def) / 50) + 2;
  b.makeChoices('move 1', 'move 1');
  expect(b.p2.active[0]!.hp).toBe(160 - hit(50) - hit(5) - hit(60));
  expect(hit(5)).toBeLessThan(hit(60));
});

it('Hail starts one of five turns over lasting hail, and fails over one that ends (effect_script_0164)', () => {
  const b = start([set(['hail'])]);
  b.field.setWeather('hail', b.p1.active[0]);
  b.field.weatherState.duration = 0;
  b.makeChoices('move 1', 'move 1');
  expect(b.field.weatherState.duration).toBe(4);
  expect(b.log.some((l) => l.startsWith('|-fail'))).toBe(false);
  b.makeChoices('move 1', 'move 1');
  expect(b.log.some((l) => l.startsWith('|-fail'))).toBe(true);
});

it('Rain Dance fails over lasting rain', () => {
  const b = start([set(['raindance'])]);
  b.field.setWeather('raindance', b.p1.active[0]);
  b.field.weatherState.duration = 0;
  b.makeChoices('move 1', 'move 1');
  expect(b.log.some((l) => l.startsWith('|-fail'))).toBe(true);
});

it('Psych Up copies Focus Energy, and leaves the user its own (BtlCmd_CopyStatStages)', () => {
  const pumped = (theirs: boolean, ours: boolean) => {
    const b = start([set(['psychup'])]);
    if (theirs) b.p2.active[0]!.addVolatile('focusenergy');
    if (ours) b.p1.active[0]!.addVolatile('focusenergy');
    b.makeChoices('move 1', 'move 1');
    return Boolean(b.p1.active[0]!.volatiles['focusenergy']);
  };
  expect([pumped(true, false), pumped(false, true), pumped(false, false)]).toEqual([true, true, false]);
});

it.each([[50, 60], [60, 50]])('Sturdy keeps off a one-hit KO before the levels are compared (%i on %i)', (user, target) => {
  const b = start([{ ...set(['horndrill']), level: user }], [{ ...set(['splash'], 'Sturdy'), level: target }]);
  b.randomChance = () => false;
  b.makeChoices('move 1', 'move 1');
  expect(b.log.filter((l) => l.startsWith('|-immune') || l.startsWith('|-miss'))).toEqual(['|-immune|p2a: Test|[from] ability: Sturdy']);
});
