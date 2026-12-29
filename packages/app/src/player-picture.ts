/**
 * The player's pictures on the overlay canvas (Fly's and the HM cut-ins', the jump to the Underground and back) in the
 * HeartGold look (`DeviceOptions.character` 1). Platinum has sheets of their own for them (`field_cutin/player_*`,
 * `underground/transition_*`), whose cells are frames of the player's field sprites; the HGSS pack has only the field
 * sprites, so each cell is drawn from the frame of Ethan or Lyra that shows the same.
 */
import { HGSS_PLAYER_SPRITES, type AssetRef, type BillboardSprite, type Registries } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';

type Frame = readonly [set: 'walk' | 'save', animation: string, step: number];

const FRAMES: Record<'underground' | 'cutIn', readonly Frame[]> = {
  /** Facing down, up, left and right, then the two steps each way. */
  underground: [
    ['walk', 'walk-down', 0],
    ['walk', 'walk-up', 0],
    ['walk', 'walk-left', 0],
    ['walk', 'walk-right', 0],
    ...(['up', 'down', 'left', 'right'] as const).flatMap((d): Frame[] => [
      ['walk', `walk-${d}`, 1],
      ['walk', `walk-${d}`, 3],
    ]),
  ],
  /** Up and down, each bending twice, then the throw's four: HeartGold's look has the bend from saving, and no throw. */
  cutIn: [
    ['walk', 'walk-up', 0],
    ['walk', 'walk-down', 0],
    ['walk', 'walk-up', 0],
    ['save', 'pose-save', 1],
    ['walk', 'walk-up', 0],
    ['save', 'pose-save', 1],
    ['save', 'pose-save', 1],
    ['save', 'pose-save', 1],
    ['walk', 'walk-down', 0],
    ['walk', 'walk-down', 1],
  ],
};

/** Where cell `cell` of a Platinum player sheet is in the HeartGold look's sprites. */
export function hgssPlayerPicture(registries: Registries, gender: 'male' | 'female', of: 'underground' | 'cutIn', cell: number): { atlas: AssetRef; x: number } {
  const [set, animation, step] = FRAMES[of][cell]!;
  const id = HGSS_PLAYER_SPRITES[set][gender] as Id;
  const sprite = registries.sprites.get(id) as BillboardSprite | undefined;
  const frame = sprite?.animations[animation]?.[step];
  if (!sprite || !frame) throw new Error(`player picture: ${id} has no ${animation} ${step}`);
  return { atlas: sprite.atlas, x: frame.frame * sprite.frameSize };
}
