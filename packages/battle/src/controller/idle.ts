/** Test-only: a tick's input that presses nothing, but A on the level-up window, which waits for a button. */
import type { Battle, InputFrame } from '@opensinnoh/contracts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };
const A: InputFrame = { ...IDLE, pressed: ['a'] };

export const idle = (b: Battle): InputFrame => (b.waitsForButton() ? A : IDLE);
