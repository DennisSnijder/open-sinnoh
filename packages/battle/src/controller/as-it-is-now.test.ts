/** Running, prize money and catching go by the battler as it is now, not by its record (decomp battleMons), on the parity fixture. */
import { describe, expect, it } from 'vitest';
import type { Pokemon } from '@opensinnoh/core';
import type { Item } from '@opensinnoh/contracts';
import { battle, configure, f, mon, registries, untilPrompt, type Harness } from './parity-fixture.ts';

const orb = registries.items.get(f('ITEM_CAPTURE_ORB'))!;
const extra = ([['SMOKE_BALL', 'FLEE'], ['AMULET_COIN', 'MONEY_UP'], ['NET_BALL', 'NONE']] as const).map(([name, holdEffect], i): Item => ({ ...orb, id: f(`ITEM_${name}`), name, holdEffect, sourceIndex: 970 + i }));
const reg = { ...registries, items: new Map([...registries.items, ...extra.map((i) => [i.id, i] as const)]) } as typeof registries;

/** A slow lead against a fast foe: `speed` is what the record says. */
function wild(item: string | null, speed = 1): Harness {
  const lead = mon('PIKACHU');
  lead.heldItem = item === null ? null : f(`ITEM_${item}`);
  lead.stats = { ...lead.stats, speed };
  const b = battle([lead], {}, reg);
  untilPrompt(b);
  const foe: Pokemon = mon('MAGIKARP');
  foe.stats = { ...foe.stats, speed: 255 };
  configure(b, 1, foe);
  return b;
}
const own = (b: Harness) => b.sim.p1.active[0]!;
const escapes = (b: Harness) => (b as unknown as { escapes(): boolean }).escapes();
/** How many of the first tries get away: each new battle's first attempt has 0 in 256. */
const always = (b: Harness) => [1, 2, 3].every(() => escapes(b));

describe('running goes by the battle', () => {
  it('a Smoke Ball gets it away; one knocked off does not', () => {
    expect(always(wild('SMOKE_BALL'))).toBe(true);
    const b = wild('SMOKE_BALL');
    own(b).itemKnockedOff = true;
    own(b).item = '' as never;
    expect(escapes(b)).toBe(false);
  });

  it('a Smoke Ball it got in the battle does', () => {
    const b = wild(null);
    own(b).item = 'smokeball' as never;
    expect(always(b)).toBe(true);
  });

  it('Run Away counts as it is now: swapped away it does not, swapped in it does', () => {
    const b = wild(null);
    expect(escapes(b)).toBe(false);
    own(b).ability = 'runaway' as never;
    expect(always(b)).toBe(true);
  });

  it('a transformed Pokémon runs at the speed it copied', () => {
    const b = wild(null);
    own(b).transformed = true;
    own(b).storedStats.spe = 255;
    expect(escapes(b)).toBe(true);
  });
});

it('an Amulet Coin knocked off before it comes in again doubles nothing', () => {
  const b = wild('AMULET_COIN');
  const c = b as unknown as { prizeMul: number; onSwitchIn(battler: number): void };
  expect(c.prizeMul).toBe(2);
  c.prizeMul = 1;
  own(b).itemKnockedOff = true;
  own(b).item = '' as never;
  c.onSwitchIn(0);
  expect(c.prizeMul).toBe(1);
});

describe('a ball goes by what the foe is now', () => {
  /** The catch value is out of reach but for the ball's own: the shakes over many tries. */
  const shakes = (b: Harness) => {
    const c = (b as unknown as { catching: { side: unknown; catchShakes(rec: Item): number } }).catching;
    c.side = b.battlers[1];
    return Array.from({ length: 200 }, () => c.catchShakes(extra[2]!)).reduce((x, y) => x + y, 0);
  };
  it('a Net Ball works on a foe that turned Water, and no longer on a Water Pokémon that turned Electric', () => {
    const water = wild(null);
    const turned = wild(null);
    turned.sim.p2.active[0]!.setType('Electric');
    expect(shakes(water)).toBeGreaterThan(shakes(turned) * 1.2);
  });
  it('a transformed foe has the catch rate of what it copied', () => {
    const easy = { ...reg, species: new Map([...reg.species, [f('SPECIES_PIKACHU'), { ...reg.species.get(f('SPECIES_PIKACHU'))!, catchRate: 255 }], [f('SPECIES_MAGIKARP'), { ...reg.species.get(f('SPECIES_MAGIKARP'))!, catchRate: 3 }]]) } as typeof registries;
    const start = () => { const b = battle([mon('PIKACHU')], {}, easy); untilPrompt(b); return b; };
    const plain = start();
    const copy = start();
    expect(copy.sim.p2.active[0]!.transformInto(copy.sim.p1.active[0]!)).toBe(true);
    expect(shakes(copy)).toBeGreaterThan(shakes(plain) * 2);
  });
});
