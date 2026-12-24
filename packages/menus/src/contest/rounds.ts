/** The contest rounds behind the round seam (contracts `CreateContestRound`, docs/research/contests.md); the contest app (contest.ts) only sees the interface. */
import type { CreateContestRound } from '@opensinnoh/contracts';
import { actingRound } from './acting.ts';
import { createDanceRound } from './dance.ts';
import { visualRound } from './visual.ts';

export const createContestRound: CreateContestRound = (kind, ctx) => {
  switch (kind) {
    case 'visual':
      return visualRound(ctx);
    case 'dance':
      return createDanceRound(ctx);
    case 'acting':
      return actingRound(ctx);
  }
};
