import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ImportKind } from './import-kind.ts';
import { importProgress, PLANS } from './import-progress.ts';

const KINDS = Object.keys(PLANS) as ImportKind[];

describe('the import as one bar', () => {
  it.each(KINDS)('%s: from nothing to all of it, never back, whatever the order of the reports', (kind) => {
    const at = importProgress(kind);
    const stages = Object.keys(PLANS[kind]);
    const values: number[] = [];
    for (const stage of stages) for (let i = 0; i <= 20; i++) values.push(at(stage, i / 20).value);
    expect(values[0]).toBeLessThan(0.1);
    expect(values.at(-1)).toBe(1);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    // A report from an earlier stage changes nothing.
    expect(at(stages[0]!, 0)).toEqual({ step: 'save', value: 1 });
  });

  it.each(KINDS)('%s: a step that was left does not come back, and the last is saving', (kind) => {
    const at = importProgress(kind);
    const steps: string[] = [];
    for (const stage of Object.keys(PLANS[kind])) for (const share of [0, 0.5, 1]) if (steps.at(-1) !== at(stage, share).step) steps.push(at(stage, share).step);
    expect(new Set(steps).size).toBe(steps.length);
    expect([steps[0], steps.at(-1)]).toEqual(['check', 'save']);
  });

  it('a Platinum import: no report is more than an eighth of the bar after the one before it', () => {
    const at = importProgress('platinum');
    // As the importer reports: the stages with parts, each part and halfway it (packages/importer/src/platinum.ts).
    const parts: Record<string, number> = { assets: 10, pictures: 26 };
    let last = 0;
    for (const stage of Object.keys(PLANS.platinum)) {
      const n = parts[stage] ?? 1;
      for (let i = 0; i <= n; i++) {
        const { value } = at(stage, i / n);
        expect(value - last, `${stage} ${i}/${n}`).toBeLessThan(0.125);
        last = value;
      }
    }
  });

  it('knows every stage an importer reports, and says so of one it does not', () => {
    const root = join(import.meta.dirname, '../../importer/src');
    const named = new Set<string>();
    for (const f of readdirSync(root, { recursive: true, encoding: 'utf8' })) if (f.endsWith('.ts') && !f.endsWith('.test.ts')) for (const m of readFileSync(join(root, f), 'utf8').matchAll(/onProgress\('(\w+)'/g)) named.add(m[1]!);
    expect(named.size).toBeGreaterThan(8);
    const known = new Set(KINDS.flatMap((k) => Object.keys(PLANS[k])));
    expect([...named].filter((s) => !known.has(s))).toEqual([]);
    expect(() => importProgress('platinum')('no such stage', 0)).toThrow('no such stage');
  });
});
