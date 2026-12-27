/**
 * What an item clears besides the status: confusion, infatuation and Nightmare (decomp BattleSystem_UseBagItem), on the
 * parity fixture with items of its own.
 */
import { describe, expect, it } from 'vitest';
import { type Id } from '@opensinnoh/core';
import { idle } from './idle.ts';
import { battle, f, mon, registries, untilPrompt, type Harness } from './parity-fixture.ts';

const cure = (name: string, flags: string[]) => ({ ...registries.items.get(f('ITEM_CALM_LEAF'))!, id: f(`ITEM_${name}`), name, sourceIndex: 950 + name.length, partyUse: { ...registries.items.get(f('ITEM_CALM_LEAF'))!.partyUse!, flags } });
const CURES = ['healSleep', 'healPoison', 'healBurn', 'healFreeze', 'healParalysis', 'healConfusion'];
const reg = { ...registries, items: new Map([...registries.items, ...[cure('FULL_HEAL', CURES), cure('YELLOW_FLUTE', ['healConfusion']), cure('RED_FLUTE', ['healAttract']), cure('AWAKENING', ['healSleep'])].map((i) => [i.id, i] as const)]) } as typeof registries;

function start(item: string, party = [mon('PIKACHU', 50, 'SPLASH')]): Harness & { bag: Record<string, { item: Id; count: number }[]> } {
  const b = battle(party, {}, reg) as ReturnType<typeof start>;
  b.bag = { medicine: [{ item: f(`ITEM_${item}`), count: 2 }] };
  untilPrompt(b);
  return b;
}
const lead = (b: Harness) => b.sim.p1.active[0]!;
const use = (b: Harness, item: string, target = 0) => {
  b.choose({ kind: 'item', item: f(`ITEM_${item}`), target });
  return untilPrompt(b);
};

describe('an item on a battler', () => {
  it.each([
    ['FULL_HEAL', 'confusion'],
    ['YELLOW_FLUTE', 'confusion'],
    ['RED_FLUTE', 'attract'],
  ])('%s ends its %s, told once', (item, condition) => {
    const b = start(item);
    expect(() => b.choose({ kind: 'item', item: f(`ITEM_${item}`), target: 0 })).toThrow(/won't have any effect/);
    if (condition === 'confusion') lead(b).addVolatile('confusion');
    else (lead(b).volatiles as Record<string, unknown>)['attract'] = b.sim.initEffectState({ id: 'attract', target: lead(b), source: b.sim.p2.active[0]! });
    b.sim.log.length = Math.min(b.sim.log.length, (b as unknown as { logPos: number }).logPos);
    // The battle bag is told, so it offers it.
    b.choose({ kind: 'bag' });
    while (!b.app()) b.step(idle(b));
    expect(b.app()).toMatchObject({ app: 'bag-select', conditions: [{ slot: 0, has: [condition] }] });
    b.appDone({ app: 'bag-select', item: null, target: null });
    untilPrompt(b);
    const said = use(b, item);
    expect(lead(b).volatiles[condition]).toBeUndefined();
    expect(said.filter((m) => /confus|love|infatuat|snapped|wits/i.test(m)).length).toBeLessThanOrEqual(1);
    // A flute stays in the bag (battle_party.c UseBagItem).
    expect(b.bag.medicine![0]!.count).toBe(item === 'FULL_HEAL' ? 1 : 2);
  });

  it('only a Pokémon in battle has them: one on the bench is refused', () => {
    const b = start('FULL_HEAL', [mon('PIKACHU', 50, 'SPLASH'), mon('SQUIRTLE', 50, 'SPLASH')]);
    lead(b).addVolatile('confusion');
    expect(() => b.choose({ kind: 'item', item: f('ITEM_FULL_HEAL'), target: 1 })).toThrow(/won't have any effect/);
  });

  it('waking it ends Nightmare', () => {
    const b = start('AWAKENING');
    const sim = lead(b);
    sim.status = 'slp' as never;
    sim.statusState = b.sim.initEffectState({ id: 'slp', target: sim, startTime: 5, time: 5 });
    (sim.volatiles as Record<string, unknown>)['nightmare'] = b.sim.initEffectState({ id: 'nightmare', target: sim });
    const hp = sim.hp;
    use(b, 'AWAKENING');
    expect([sim.status, sim.volatiles['nightmare'], sim.hp]).toEqual(['', undefined, hp]);
  });
});
