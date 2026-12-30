/** Random presses from inside the contests, the Poffin kitchen, the slots and other one-off screens, and on from there. */
import { hasSlotMachines, ROM } from '../rom.ts';
import { randomScenes, type Scene } from './random-scenes.ts';

/** The game corner of a build with no slot machines has none to play. */
const SLOTS: Scene[] = ROM && hasSlotMachines() ? [['sys-game-corner-slots.replay', 16, 'slots']] : [];

randomScenes('in the contests and the side games', [
  ['sys-contest-normal-cool.replay', 41, 'contest'],
  ['sys-contest-hall-story.replay', 60, 'contest'],
  ['sys-contest-practice-dance.replay', 40, 'contest'],
  ['sys-contest-practice-acting.replay', 50, 'contest'],
  ['sys-contest-photo.replay', 28, 'contest-photo'],
  ['sys-poffin-cook.replay', 23, 'poffin-cooking'],
  ...SLOTS,
  ['sys-scratch-off.replay', 22, 'scratch-off'],
  ['sys-tv-gallery.replay', 31, 'gallery-dress-up'],
  ['sys-seals-capsule.replay', 28, 'capsule-editor'],
  ['sys-hof-pc.replay', 21, 'hall-of-fame'],
  ['sys-hall-of-fame.replay', 23, 'hall-of-fame'],
  ['sys-trade-abra.replay', 16, 'trade'],
  ['sys-mail.replay', 100, 'mailbox'],
  ['svc-hatch.replay', 17, 'hatch'],
  ['svc-rare-candy.replay', 30, 'evolution'],
]);
