/** The plan of the upgrades: which steps, and what a build tells the versions before it. */
import { describe, expect, it } from 'vitest';
import { STEPS } from './import-steps.ts';
import { VERSIONS } from './import-kind.ts';
import { announce, UPGRADES, upgradePath, type Upgrade } from './import-upgrades.ts';

const steps: Upgrade[] = [
  { from: 'p-1', to: 'p-2', rom: true },
  { from: 'p-3', to: 'p-4', rom: false },
  { from: 'p-2', to: 'p-3', rom: false },
  { from: 'h-1', to: 'h-2', rom: false },
];

it('the list is a chain to what the importers make now, and each step has its code', () => {
  const list: readonly Upgrade[] = UPGRADES;
  for (const end of ['from', 'to'] as const) expect(new Set(list.map((s) => s[end])).size, end).toBe(list.length);
  // A bump without a step leaves the ones before it with nowhere to go: they are deleted then.
  expect(list.filter(({ from }) => !Object.values(VERSIONS).some((to) => upgradePath(from, to)))).toEqual([]);
  expect(Object.keys(STEPS).sort()).toEqual(list.map((s) => s.from).sort());
});

it('the steps to a version are those of an unbroken chain, in order', () => {
  expect(upgradePath('p-1', 'p-4', steps)!.map((s) => s.to)).toEqual(['p-2', 'p-3', 'p-4']);
  expect(upgradePath('p-3', 'p-4', steps)!.map((s) => s.to)).toEqual(['p-4']);
  expect(upgradePath('p-0', 'p-4', steps)).toBeNull();
  // The version after the last step has none.
  expect(upgradePath('p-3', 'p-5', steps)).toBeNull();
  expect(upgradePath('p-4', 'p-3', steps)).toBeNull();
});

describe('what a build announces', () => {
  /** What OpenSinnoh up to v0.33.0 asks for: every import whose version is not the one announced. */
  const v033Asks = (version: string, kind: 'platinum' | 'addon', next: Record<string, unknown>) => version !== next[kind];

  it('is every version it plays, and whether that takes the kept ROM', () => {
    expect(announce({ platinum: 'p-4', addon: 'h-2' }, steps).plays).toEqual({ 'p-4': false, 'p-3': false, 'p-2': false, 'p-1': true, 'h-2': false, 'h-1': false });
    expect(announce({ platinum: 'p-5', addon: 'h-2' }, steps).plays).toEqual({ 'p-5': false, 'h-2': false, 'h-1': false });
  });

  it('makes v0.33.0 ask for a ROM only when the build needs one', () => {
    // One step from what it has.
    expect(v033Asks('p-3', 'platinum', announce({ platinum: 'p-4', addon: 'h-2' }, steps.slice(1, 2)))).toBe(false);
    expect(v033Asks('h-1', 'addon', announce({ platinum: 'p-4', addon: 'h-2' }, steps))).toBe(false);
    // Two steps.
    expect(v033Asks('p-2', 'platinum', announce({ platinum: 'p-4', addon: 'h-2' }, steps))).toBe(false);
    // A step that reads the ROM, and a version with no step.
    expect(v033Asks('p-1', 'platinum', announce({ platinum: 'p-4', addon: 'h-2' }, steps))).toBe(true);
    expect(v033Asks('p-3', 'platinum', announce({ platinum: 'p-5', addon: 'h-2' }, steps))).toBe(true);
    // No importer changed.
    expect(v033Asks('p-4', 'platinum', announce({ platinum: 'p-4', addon: 'h-2' }, []))).toBe(false);
  });
});
