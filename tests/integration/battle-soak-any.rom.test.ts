/** The battle soak (tests/battle-soak.ts) on a few fixed seeds: random parties with any moves, abilities and items, in every kind of battle. */
import { describe } from 'vitest';
import { soakSuite } from './battle-soak-suite.ts';

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('battle soak: any moves, abilities and items (OPENSINNOH_NDS_ROM)', () =>
  soakSuite(['any-wild', 'any-wild-double', 'any-trainer', 'any-double', 'any-pair', 'any-tag']));
