import { describe, expect, it } from 'vitest';
import { objectiveTexts } from './objectives.ts';

describe('objectiveTexts', () => {
  it('has the same texts in every language, each one in words of its own', () => {
    const en = objectiveTexts('en');
    const de = objectiveTexts('de');
    expect(Object.keys(de)).toEqual(Object.keys(en));
    expect(en['OpenSinnoh_Objective_VisitBarry']).toBe('Visit {var 0} in the house next door.');
    for (const id of Object.keys(en)) expect(de[id], id).not.toBe(en[id]);
    // The rival goes by the name the player gave him.
    for (const text of [...Object.values(en), ...Object.values(de)]) expect(text).not.toContain('Barry');
    for (const id of Object.keys(en)) expect(de[id]!.includes('{var 0}'), id).toBe(en[id]!.includes('{var 0}'));
  });
});
