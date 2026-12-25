import { describe, expect, it } from 'vitest';
import { dsOrder } from './ds-order.ts';

/** p1a the user, p2b faster than p2a. */
const RANK = ['p1a', 'p2b', 'p2a', 'p1b'];
const order = (...log: string[]) => dsOrder(log.map((l) => l.split('|')), (ident) => RANK.indexOf(ident.slice(0, 3))).map((l) => l.join('|'));

describe("a move's lines in the DS's order", () => {
  it('recoil and the hits counted come before the faint, Life Orb and the experience after it', () => {
    expect(
      order(
        '|move|p1a: A|Brave Bird|p2a: B', '|-supereffective|p2a: B', '|-crit|p2a: B', '|split|p2', '|-damage|p2a: B|0 fnt', '|-damage|p2a: B|0 fnt', '|faint|p2a: B',
        '|-damage|p1a: A|50/90|[from] Recoil', '|-damage|p1a: A|41/90|[from] item: Life Orb', '|win|player',
      ),
    ).toEqual([
      '|move|p1a: A|Brave Bird|p2a: B', '|-damage|p2a: B|0 fnt', '|-crit|p2a: B', '|-supereffective|p2a: B', '|-damage|p1a: A|50/90|[from] Recoil', '|faint|p2a: B',
      '|-damage|p1a: A|41/90|[from] item: Life Orb', '|-opensinnohexp', '|win|player',
    ]);
  });

  it('a multi-hit move says its effectiveness once, after the last hit', () => {
    expect(
      order('|move|p1a: A|Fury Attack|p2a: B', '|-resisted|p2a: B', '|-damage|p2a: B|60/90', '|-resisted|p2a: B', '|-crit|p2a: B', '|-damage|p2a: B|40/90', '|-resisted|p2a: B', '|-damage|p2a: B|20/90', '|-hitcount|p2a: B|3', '|'),
    ).toEqual(['|move|p1a: A|Fury Attack|p2a: B', '|-damage|p2a: B|60/90', '|-damage|p2a: B|40/90', '|-crit|p2a: B', '|-damage|p2a: B|20/90', '|-resisted|p2a: B', '|-hitcount|p2a: B|3', '|']);
  });

  it('a spread move is told target by target, the fastest first; its user falls last, the experience after all', () => {
    expect(
      order(
        '|move|p1a: A|Explosion|p2b: C|[spread] p1b,p2a,p2b', '|-immune|p1b: D', '|-supereffective|p2b: C', '|-damage|p2a: B|0 fnt', '|-damage|p2b: C|30/90', '|faint|p1a: A', '|faint|p2a: B',
        '|-activate|p2b: C|confusion', '|move|p2b: C|Splash|p2b: C',
      ),
    ).toEqual([
      '|move|p1a: A|Explosion|p2b: C|[spread] p1b,p2a,p2b', '|-damage|p2b: C|30/90', '|-supereffective|p2b: C', '|-damage|p2a: B|0 fnt', '|faint|p2a: B', '|-immune|p1b: D', '|faint|p1a: A', '|-opensinnohexp',
      '|-activate|p2b: C|confusion', '|move|p2b: C|Splash|p2b: C',
    ]);
  });

  it('Destiny Bond takes the attacker first', () => {
    expect(order('|move|p1a: A|Tackle|p2a: B', '|-damage|p2a: B|0 fnt', '|faint|p2a: B', '|-activate|p2a: B|move: Destiny Bond', '|faint|p1a: A', '|')).toEqual([
      '|move|p1a: A|Tackle|p2a: B', '|-damage|p2a: B|0 fnt', '|-activate|p2a: B|move: Destiny Bond', '|faint|p1a: A', '|faint|p2a: B', '|-opensinnohexp', '|',
    ]);
  });

  it("at the turn's end the experience follows the faints of one check", () => {
    expect(order('|', '|-damage|p2a: B|0 fnt|[from] psn', '|faint|p2a: B', '|-damage|p1a: A|9/90|[from] psn')).toEqual(['|', '|-damage|p2a: B|0 fnt|[from] psn', '|faint|p2a: B', '|-opensinnohexp', '|-damage|p1a: A|9/90|[from] psn']);
  });

  it('a reason of ours stands for the plain failure, past the debug lines', () => {
    expect(order('|move|p1a: A|Confuse Ray||[still]', '|-opensinnohwhy|p2a: B|confusion', '|debug|x', '|-fail|p1a: A', '|')).toEqual(['|move|p1a: A|Confuse Ray||[still]', '|-opensinnohwhy|p2a: B|confusion', '|']);
    expect(order('|move|p1a: A|Attract|p2a: B', '|-opensinnohwhy|p2a: B|Oblivious', '|-immune|p2a: B', '|')).toEqual(['|move|p1a: A|Attract|p2a: B', '|-opensinnohwhy|p2a: B|Oblivious', '|']);
    // Stopped by something else.
    expect(order('|move|p1a: A|Attract|p2a: B', '|-opensinnohwhy|p2a: B|Oblivious', '|-activate|p2a: B|move: Protect', '|')).toEqual(['|move|p1a: A|Attract|p2a: B', '|-activate|p2a: B|move: Protect', '|']);
  });

  it("Rage says its raise in its own words, after the hit's other effects, and nothing at the top", () => {
    const hit = ['|move|p2a: B|Mud Bomb|p1a: A', '|-damage|p1a: A|50/90'];
    expect(order(...hit, '|-opensinnohwhy|p1a: A|Rage', '|-boost|p1a: A|atk|1', '|-unboost|p1a: A|accuracy|1', '|')).toEqual([...hit, '|-unboost|p1a: A|accuracy|1', '|-opensinnohwhy|p1a: A|Rage', '|']);
    expect(order(...hit, '|-opensinnohwhy|p1a: A|Rage', '|-boost|p1a: A|atk|0', '|')).toEqual([...hit, '|']);
  });

  it('two stats at their end are one line, one of them is none', () => {
    const move = '|move|p1a: A|Bulk Up|p1a: A';
    expect(order(move, '|-boost|p1a: A|atk|0', '|-boost|p1a: A|def|0', '|')).toEqual([move, '|-boost|p1a: A|stats|0', '|']);
    expect(order(move, '|-boost|p1a: A|atk|0', '|-boost|p1a: A|def|1', '|')).toEqual([move, '|-boost|p1a: A|def|1', '|']);
    const memento = '|move|p1a: A|Memento|p2a: B';
    expect(order(memento, '|-unboost|p2a: B|atk|0', '|-unboost|p2a: B|spa|0', '|faint|p1a: A', '|')).toEqual([memento, '|-fail|p1a: A', '|faint|p1a: A', '|-opensinnohexp', '|']);
  });

  it('Rapid Spin frees of the trap first, then of Leech Seed and what lies on the ground', () => {
    const from = '[from] move: Rapid Spin';
    const hit = ['|move|p1a: A|Rapid Spin|p2a: B', '|-damage|p2a: B|50/90'];
    expect(order(...hit, `|-end|p1a: A|Leech Seed|${from}|[of] p1a: A`, `|-sideend|p1: P|Stealth Rock|${from}|[of] p1a: A`, `|-sideend|p1: P|Spikes|${from}|[of] p1a: A`, '|-end|p1a: A|Wrap|[partiallytrapped]', '|')).toEqual([
      ...hit, `|-end|p1a: A|Wrap|[partiallytrapped]|${from}`, `|-end|p1a: A|Leech Seed|${from}|[of] p1a: A`, `|-sideend|p1: P|Spikes|${from}|[of] p1a: A`, `|-sideend|p1: P|Stealth Rock|${from}|[of] p1a: A`, '|',
    ]);
  });

  it('an uproar wakes each sleeper as it would move, or at the end of the turn', () => {
    const woken = (who: string) => `|-curestatus|${who}|slp|[msg]|[from] move: Uproar`;
    const move = '|move|p1a: A|Uproar|p2a: B';
    const cures = ['|-curestatus|p1b: D|slp|[msg]', '|-curestatus|p2a: B|slp|[msg]'];
    const upkeep = '|-start|p1a: A|Uproar|[upkeep]';
    expect(order(move, ...cures, '|-damage|p2a: B|50/90', '|-start|p1a: A|Uproar', '|move|p2a: B|Tackle|p1a: A', '|-damage|p1a: A|60/90', '|', upkeep, '|upkeep')).toEqual([
      move, '|-damage|p2a: B|50/90', '|-start|p1a: A|Uproar', woken('p2a: B'), '|move|p2a: B|Tackle|p1a: A', '|-damage|p1a: A|60/90', '|', woken('p1b: D'), upkeep, '|upkeep',
    ]);
    // Felled by it, it wakes no more.
    expect(order(move, cures[1]!, '|-damage|p2a: B|0 fnt', '|faint|p2a: B', '|', upkeep)).toEqual([move, '|-damage|p2a: B|0 fnt', '|faint|p2a: B', '|-opensinnohexp', '|', upkeep]);
  });
});
