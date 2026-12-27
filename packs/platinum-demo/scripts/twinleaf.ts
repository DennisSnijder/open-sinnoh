// The collector in Twinleaf Town says a new line. The label is the game's own, so this script takes its place; it is
// written for the mod, as the text in data.json is, and holds nothing of the game.
import { label, text } from '@opensinnoh/script';

const SE_SELECT = 1500; // the game's number for the sound of talking to somebody

export default [
  label('platinum:TwinleafTown_Collector', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    s.message(text('platinum-demo:Text_LanternRumor'));
    s.waitButton();
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),
];
