/** Random presses from inside the Battle Frontier's rooms and the Underground, and on from there. */
import { randomScenes } from './random-scenes.ts';

randomScenes('in the Battle Frontier and the Underground', [
  ['sys-tower-single.replay', 49, 'battle'],
  ['sys-tower-double.replay', 47, 'battle'],
  ['sys-tower-multi.replay', 76, 'battle'],
  ['sys-factory-single.replay', 34, 'factory'],
  ['sys-factory-single.replay', 66, 'factory'],
  ['sys-hall-single.replay', 37, 'hall-board'],
  ['sys-castle-single.replay', 52, 'castle'],
  ['sys-castle-single.replay', 87, 'castle'],
  ['sys-arcade-single.replay', 42, 'arcade'],
  ['sys-frontier-records.replay', 35, 'frontier-records'],
  ['sys-underground-dig.replay', 15, 'mining'],
  ['sys-underground-trap.replay', 23, 'ug-trap'],
  ['sys-underground-hole.replay', 10, 'ug-trap'],
  ['sys-underground-vendor.replay', 10, 'ug-vendor'],
  ['sys-underground-base.replay', 34, 'ug-base'],
  ['sys-underground-base.replay', 127, 'ug-pc'],
]);
