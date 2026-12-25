/**
 * Trainer battle sprites (decomp pokemon.c SpriteSystem_NewManagedSpriteTrainer): five members per
 * set (characters, palette, cells, animations, a scanned picture we do not need), trfgra one set per
 * trainer class, trbgra one per class that has its own back picture (in class order), then D/P's rival.
 * The cells use VRAM transfer: each picture of the throw is its own range of the characters.
 */
import type { TrainerSprite } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { frameAttributes } from './nanr.ts';
import type { Sheets } from './sheets.ts';

const SET = 5;

/** The classes with a back picture, in trbgra order (res/trainers/classes: those with back.png, class order). */
const BACK_CLASSES = [
  'TRAINER_CLASS_PLAYER_MALE',
  'TRAINER_CLASS_PLAYER_FEMALE',
  'TRAINER_CLASS_RIVAL',
  'TRAINER_CLASS_TRAINER_CHERYL',
  'TRAINER_CLASS_TRAINER_RILEY',
  'TRAINER_CLASS_TRAINER_MARLEY',
  'TRAINER_CLASS_TRAINER_BUCK',
  'TRAINER_CLASS_TRAINER_MIRA',
  'TRAINER_CLASS_DP_PLAYER_MALE',
  'TRAINER_CLASS_DP_PLAYER_FEMALE',
];

/**
 * Where a game keeps its trainer pictures: the front archive (one set per class), the back archive and the class
 * of each back set (null: a set no class shows), and the classes' name prefix (the sheets are named without it).
 */
export interface TrainerSpriteLayout {
  ns: string;
  front: string;
  back: string;
  backClasses: (string | null)[];
  classPrefix: string;
  /** The intros' frames that flash the screen are read (`Ui2dFrame.flash`). */
  flashes?: true;
}
export const PLATINUM_TRAINER_SPRITES: TrainerSpriteLayout = {
  ns: 'platinum',
  front: '/poketool/trgra/trfgra.narc',
  back: '/poketool/trgra/trbgra.narc',
  // Then D/P's rival.
  backClasses: [...BACK_CLASSES, null],
  classPrefix: 'TRAINER_CLASS_',
  flashes: true,
};
/** BattleDisplay_AdvanceTrainerThrowAnim: the frame attribute that starts SysTask_ScreenFlashForThrow, and the intro's sequence. */
const FLASH = 1;
const INTRO = 1;

/** `classIds[i]` = the id of trainer class i (`platinum:TRAINER_CLASS_*`). */
export function importTrainerSprites(fs: NitroFs, classIds: Id[], sheets: Sheets, layout: TrainerSpriteLayout = PLATINUM_TRAINER_SPRITES): TrainerSprite[] {
  const front = readNarc(fs.file(layout.front));
  const back = readNarc(fs.file(layout.back));
  if (front.length !== classIds.length * SET) throw new Error(`${layout.front}: ${front.length} members for ${classIds.length} classes`);
  if (back.length !== layout.backClasses.length * SET) throw new Error(`${layout.back}: ${back.length} members for ${layout.backClasses.length} sets`);
  const frontSheet = (name: string, i: number): Id => {
    const sheet = sheets.obj(`trainers/${name}/front`, front, set(i * SET));
    const intro = sheets.records.at(-1)!.animations?.[INTRO];
    if (layout.flashes) for (const [k, a] of (frameAttributes(front[i * SET + 3]!)[INTRO] ?? []).entries()) if (a === FLASH) intro!.frames[k]!.flash = true;
    return sheet;
  };
  const set = (base: number) => ({ ncgr: base, nclr: base + 1, ncer: base + 2, nanr: base + 3 });
  return classIds.map((id, i) => {
    const local = id.slice(layout.ns.length + 1);
    if (!id.startsWith(`${layout.ns}:${layout.classPrefix}`)) throw new Error(`trainer sprites: class ${id} is not ${layout.ns}:${layout.classPrefix}*`);
    const name = local.slice(layout.classPrefix.length).toLowerCase();
    const b = layout.backClasses.indexOf(local);
    return {
      id,
      sourceIndex: i,
      front: frontSheet(name, i),
      ...(b >= 0 ? { back: sheets.obj(`trainers/${name}/back`, back, set(b * SET)) } : {}),
    };
  });
}
