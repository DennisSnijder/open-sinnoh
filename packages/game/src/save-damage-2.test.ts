import { it } from 'vitest';
import { refusesWhatALoadRefuses } from '../test/save-damage.ts';

it('a save written a little each tick refuses what a load refuses (2 of 2)', { timeout: 60_000 }, () => refusesWhatALoadRefuses(2, 2));
