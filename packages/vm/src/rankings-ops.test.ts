/** The ranking machines (rankings-ops.ts) on the fixture pack with a synthetic text bank: the lists, the values and their limits, and the way out. */
import { describe, expect, it } from 'vitest';
import { parseIR, type Id } from '@opensinnoh/core';
import type { Registries } from '@opensinnoh/contracts';
import { TOWER_RECORDS } from '@opensinnoh/services';
import { Driver, loadFixture, newState, replaceByNumber } from './test-support.ts';

const fixture = loadFixture();
/** 40 messages as the bank's: 0–12 titles, 13 exit, 14 the entry, 15–21 values, 22 the question, 23–35 explanations. */
const text = (i: number) => (i === 14 ? '{var 0}. {var 1}' : i >= 15 && i <= 21 ? '{var 0} v' + i : `T${i}`);
const registries = (() => {
  const out = Object.fromEntries(Object.entries(fixture.registries).map(([k, m]) => [k, new Map(m as Map<Id, unknown>)])) as Record<string, Map<Id, unknown>>;
  const messages = Array.from({ length: 40 }, (_, i) => `fixture:Rankings_${i}` as Id);
  messages.forEach((id, i) => out.texts!.set(id, { id, text: text(i) }));
  out.textBanks!.set('fixture:BANK_RANKINGS' as Id, { id: 'fixture:BANK_RANKINGS', sourceIndex: 532, messages });
  replaceByNumber(out, fixture.registries);
  return out as unknown as Registries;
})();

/** Opens the machine; `row(i)` shows record i's ranking and gives its two texts, then goes back to the list. */
function open(machine: number, counts: Record<number, number>) {
  const labels = new Map([...fixture.labels, ...Object.entries(parseIR(`fixture:Run::\n  start_rankings_machine ${machine}\n  end\n`).labels).map(([id, commands]) => [id as Id, { pack: 'test', commands }] as const)]);
  const d = new Driver(registries, labels, newState());
  d.state.records.counts = counts;
  d.vm.start({ label: 'fixture:Run' as Id, zone: 'fixture:TOWN', source: 'test' });
  d.until(() => d.vm.view().menu !== null);
  for (let i = 0; i < 4; i++) d.tick();
  const row = (i: number) => {
    while (d.vm.view().menu!.cursor < i) d.press('down');
    d.press('a');
    const v = d.vm.view();
    expect(v.menu).toBeNull();
    const out = [...v.floorWindow!.lines.map((l) => l.text), v.message!.text];
    d.press('b');
    expect(d.vm.view().floorWindow).toBeUndefined();
    expect(d.vm.view().menu!.cursor).toBe(i);
    return out;
  };
  return { d, row };
}

describe('start_rankings_machine (decomp rankings_machine.c)', () => {
  it('lists the category\'s records and EXIT, and shows the player\'s own row with the explanation', () => {
    const { d, row } = open(1, { 41: 1234, 9: 2_000_000, 11: 7, 10: 3 });
    const name = d.state.names.player;
    expect(d.vm.view().menu).toMatchObject({ entries: ['T6', 'T7', 'T8', 'T9', 'T13'], x: 32, y: 8, width: 192 });
    expect(d.vm.view().message!.text).toBe('T22');
    expect(row(0)).toEqual([`1. ${name}`, '  1234 v19', 'T29']);
    expect(row(1)).toEqual([`1. ${name}`, '999999 v19', 'T30']);
    expect(row(2)).toEqual([`1. ${name}`, '     7 v18', 'T31']);
    expect(row(3)).toEqual([`1. ${name}`, '     3 v19', 'T32']);
    d.press('b');
    expect(d.vm.view()).toMatchObject({ menu: null, message: null });
    d.until(() => !d.vm.running());
    expect([...d.log.keys.keys()]).toEqual([]);
  });

  it('averages the Battle Tower\'s streaks and the Contests\' wins; the group room\'s machines show the same', () => {
    const tower = open(3, { [TOWER_RECORDS.challenges]: 4, [TOWER_RECORDS.victories]: 23 });
    expect(tower.d.vm.view().menu!.entries).toEqual(['T0', 'T1', 'T2', 'T3', 'T4', 'T5', 'T13']);
    expect(tower.row(0)[1]).toBe('   0 v15');
    expect(tower.row(5)[1]).toBe('5 v16');
    const contests = open(2, { 90: 3, 92: 2, 94: 5 });
    expect([contests.row(0)[1], contests.row(1)[1], contests.row(2)[1]]).toEqual(['   2 v21', '  66 v20', '    5 v17']);
    contests.d.press('down');
    contests.d.press('a');
    contests.d.until(() => !contests.d.vm.running());
  });
});
