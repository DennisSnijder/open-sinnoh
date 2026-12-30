/**
 * The player's pictures outside the field in the HeartGold look (`inHgssLook`), each in place of one of Platinum's:
 *
 * - Fly's and the HM cut-ins' and the jump to the Underground and back (`field_cutin/player_*`, `underground/transition_*`):
 *   their cells are frames of the player's field sprites, and the HGSS pack has only the field sprites, so each cell is
 *   drawn from the frame of Ethan or Lyra that shows the same.
 * - The Trainer Card, the Hall of Fame and the Pokédex's height page: their trainer class's front picture. (In battle the
 *   class itself is theirs: battle/controller.ts.)
 * - The Pokédex's scale and the Town Map: the field sprite facing down, whole or its head.
 *
 * The League's cut-in and the naming screen keep Platinum's: the pack has no such picture of them.
 */
import { HGSS_PLAYER_CLASSES, HGSS_PLAYER_SPRITES, type AssetRef, type BillboardSprite, type Registries, type Ui2dSheet } from '@opensinnoh/contracts';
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

type Gender = 'male' | 'female';

/** A frame of the HeartGold look's field sprites: its atlas and its left edge there. */
function fieldFrame(registries: Registries, gender: Gender, [set, animation, step]: Frame): { atlas: AssetRef; x: number } {
  const id = HGSS_PLAYER_SPRITES[set][gender] as Id;
  const sprite = registries.sprites.get(id) as BillboardSprite | undefined;
  const frame = sprite?.animations[animation]?.[step];
  if (!sprite || !frame) throw new Error(`player picture: ${id} has no ${animation} ${step}`);
  return { atlas: sprite.atlas, x: frame.frame * sprite.frameSize };
}

/** Where cell `cell` of a Platinum player sheet is in the HeartGold look's sprites. */
export function hgssPlayerPicture(registries: Registries, gender: Gender, of: 'underground' | 'cutIn', cell: number): { atlas: AssetRef; x: number } {
  return fieldFrame(registries, gender, FRAMES[of][cell]!);
}

/** The front picture of Ethan or Lyra. */
export function hgssPlayerFront(registries: Registries, gender: Gender): Ui2dSheet {
  const front = registries.trainerSprites.get(HGSS_PLAYER_CLASSES[gender] as Id)?.front;
  const sheet = front && registries.ui2d.get(front);
  if (!sheet) throw new Error(`player picture: no front picture of ${HGSS_PLAYER_CLASSES[gender]}`);
  return sheet;
}

/**
 * Lucas's and Dawn's place in their own front pictures. The Trainer Card's portrait is that picture cut to them, and the
 * Pokédex's black shape has it in a larger cell: HeartGold's picture goes where theirs would start.
 */
export const FRONT_INSET = { male: { x: 25, y: 13 }, female: { x: 24, y: 13 } } as const;

/** The heads of Ethan and Lyra (her hair stands out at the sides) in their field sprites facing down. */
const HEADS = { male: { x: 7, y: 7, w: 17, h: 15 }, female: { x: 2, y: 5, w: 27, h: 17 } } as const;

/** The field sprite facing down as a sheet cell about its middle: whole (32×32), or its head alone. */
export function hgssPlayerIcon(registries: Registries, gender: Gender, part: 'body' | 'head'): { atlas: AssetRef; cell: Ui2dSheet['cells'][number] } {
  const { atlas, x } = fieldFrame(registries, gender, ['walk', 'walk-down', 0]);
  const { x: dx, y, w, h } = part === 'head' ? HEADS[gender] : { x: 0, y: 0, w: 32, h: 32 };
  return { atlas, cell: { x: x + dx, y, w, h, ox: w >> 1, oy: h >> 1 } };
}
