import { describe, expect, it } from 'vitest';
import type { Id } from './ids.ts';
import { bySharedSource, bySource, hasNumber, numberIndex, ownNumber, runningNumbers, scriptNumber, sharedNumberIndex, unnumberedRecord, type Numbered } from './numbers.ts';

const records = (...rs: Numbered[]) => new Map(rs.map((r) => [r.id, r]));
const r = (id: string, sourceIndex?: number, archive?: string): Numbered => ({ id: id as Id, ...(sourceIndex === undefined ? {} : { sourceIndex }), ...(archive ? { archive } : {}) });

describe('records by number (johto-expansion.md decision 2)', () => {
  it("a number names a record of the namespace asked, whichever namespace's record comes first", () => {
    for (const sprites of [records(r('hgss:SPRITE_FOLLOWER_1', 297), r('platinum:SPRITE_PLAYER', 297)), records(r('platinum:SPRITE_PLAYER', 297), r('hgss:SPRITE_FOLLOWER_1', 297))]) {
      expect(bySource(sprites, 297, 'platinum')?.id).toBe('platinum:SPRITE_PLAYER');
      expect(bySource(sprites, 297, 'hgss')?.id).toBe('hgss:SPRITE_FOLLOWER_1');
      expect(bySource(sprites, 297, 'fogbound-valley')).toBeUndefined();
    }
  });

  it('a registry numbered per archive keys by namespace and archive', () => {
    const systems = records(r('platinum:waza/4', 4), r('platinum:ball/4', 4, 'ball'));
    expect(bySource(systems, 4, 'platinum')?.id).toBe('platinum:waza/4');
    expect(bySource(systems, 4, 'platinum', 'ball')?.id).toBe('platinum:ball/4');
  });

  it('two records of one namespace with a number fail loudly, naming both', () => {
    expect(() => numberIndex(records(r('platinum:VAR_A', 0x8004), r('platinum:VAR_B', 0x8004)))).toThrow('platinum:VAR_A and platinum:VAR_B both have number 32772 in namespace platinum');
    expect(() => bySource(records(r('platinum:VAR_A', 1), r('platinum:VAR_B', 1)), 1, 'platinum')).toThrow('both have number 1');
  });

  it('species, moves, items and the like share one numbering: a number is one record across namespaces', () => {
    const items = records(r('platinum:ITEM_POKE_BALL', 4), r('hgss:ITEM_LEVEL_BALL', 495), r('mod:ITEM_TOKEN'));
    expect(bySharedSource(items, 495)?.id).toBe('hgss:ITEM_LEVEL_BALL');
    expect(bySharedSource(items, 4)?.id).toBe('platinum:ITEM_POKE_BALL');
    expect(() => sharedNumberIndex(records(r('platinum:ITEM_HM05', 424), r('hgss:ITEM_HM05', 424)))).toThrow('platinum:ITEM_HM05 and hgss:ITEM_HM05 both have number 424 (one numbering all games share)');
  });

  it("mods' records get the numbers above the highest, in load order, and the records stay as they are", () => {
    const items = records(r('one:ITEM_TOKEN'), r('platinum:ITEM_POKE_BALL', 4), r('hgss:ITEM_LEVEL_BALL', 495), r('two:ITEM_TOKEN'));
    const numbers = runningNumbers(items);
    expect([...items.keys()].map((id) => numbers.of(id))).toEqual([496, 4, 495, 497]);
    expect(numbers.records.get(497)?.id).toBe('two:ITEM_TOKEN');
    expect(items.get('two:ITEM_TOKEN' as Id)).toEqual({ id: 'two:ITEM_TOKEN' });
  });

  it("a script's number for a mod's record finds it again, in a registry the games number apart too", () => {
    const flags = records(r('platinum:FLAG_A', 7), r('hgss:FLAG_B', 7), r('one:FLAG_OWN'));
    expect(['platinum:FLAG_A', 'hgss:FLAG_B', 'one:FLAG_OWN'].map((id) => scriptNumber(flags, id as Id))).toEqual([7, 7, 8]);
    expect(unnumberedRecord(flags, 8)?.id).toBe('one:FLAG_OWN');
    expect(unnumberedRecord(flags, 7)).toBeUndefined();
    expect(() => scriptNumber(flags, 'two:FLAG_GONE' as Id)).toThrow('two:FLAG_GONE has no number');
  });

  it("a record's own number counts against a game's constant only in that game", () => {
    const boulder = r('hgss:SPRITE_BOULDER', 84);
    expect(hasNumber(boulder, 84, 'platinum')).toBe(false);
    expect(hasNumber(boulder, 84, 'hgss')).toBe(true);
    expect(ownNumber(boulder, 'platinum')).toBeUndefined();
    expect(ownNumber(boulder, 'hgss')).toBe(84);
  });
});
