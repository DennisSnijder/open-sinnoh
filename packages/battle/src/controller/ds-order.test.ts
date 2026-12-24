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
});
