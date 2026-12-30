/** Random presses in the places apart from the map: the Distortion World, a lift, the Champion's room, the credits and what follows them. */
import { randomScenes } from './random-scenes.ts';

randomScenes('in the Distortion World, in a lift and at the end of the story', [
  ['dw-1f.replay', 16, 'field'],
  ['dw-b1f.replay', 5, 'field'],
  ['dw-b2f.replay', 5, 'field'],
  ['dw-b3f.replay', 38, 'field'],
  ['dw-b4f.replay', 9, 'field'],
  ['dw-b5f.replay', 9, 'field'],
  ['dw-b6f.replay', 186, 'field'],
  ['dw-b7f.replay', 11, 'field'],
  ['dw-b7f.replay', 31, 'battle'],
  ['dw-giratina-room.replay', 11, 'field'],
  ['dw-turnback-room.replay', 9, 'field'],
  ['dw-turnback-wall.replay', 7, 'field'],
  ['sys-elevator.replay', 22, 'field'],
  ['sys-hall-of-fame.replay', 20, 'battle'],
  ['sys-hall-of-fame.replay', 40, 'credits'],
  ['m5-league-lost.replay', 42, 'field'],
  ['sys-underground-enter.replay', 28, 'field'],
]);
