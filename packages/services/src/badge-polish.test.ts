import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import type { GameState, Registries } from '@opensinnoh/contracts';
import { polishBadge, polishLevel, tarnishBadges } from './badge-polish.ts';

const [COAL, FOREST] = ['p:BADGE_ID_COAL', 'p:BADGE_ID_FOREST'] as Id[];
const registries = (badges?: Id[]) => ({ newGame: new Map([['p:NEW_GAME', { badges }]]) }) as unknown as Registries;

describe('the badges’ polish', () => {
  it('has five levels', () => {
    expect([0, 99, 100, 139, 140, 169, 170, 189, 190, 199].map(polishLevel)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('takes more strokes the brighter it is, up to 199', () => {
    const state = { badges: [COAL] } as unknown as GameState;
    const points = (n: number) => { let left = 0; for (let i = 0; i < n; i++) left = polishBadge(state, COAL!, left + 1); return state.badgePolish?.[COAL!]; };
    expect(points(3)).toBeUndefined();
    expect(points(4)).toBe(141);
    expect(points(29 * 4)).toBe(170);
    expect(points(29 * 15)).toBe(199);
    expect(points(100)).toBe(199);
  });

  it('dulls by 10 a day, not under 0 and not in HeartGold’s case', () => {
    const state = { badges: [COAL, FOREST], badgePolish: { [FOREST!]: 15 } } as unknown as GameState;
    tarnishBadges(registries(), state, 2);
    expect(state.badgePolish).toEqual({ [COAL!]: 120, [FOREST!]: 0 });
    tarnishBadges(registries([COAL!]), state, 2);
    expect(state.badgePolish![COAL!]).toBe(120);
  });
});
