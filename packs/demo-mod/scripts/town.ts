// The town: the guide says a new line, and a keeper stands beside the way into the mod's own zone.
import { eq, label, lt, map, text, variable, type Script, type Text } from '@opensinnoh/script';

const RESULT = variable('fixture:VAR_RESULT');
/** 1 once the player has chosen a companion. */
const SCENE = variable('fixture:VAR_SCENE');

/** Says a line, waits for a button and closes the box. */
function say(s: Script, line: Text): void {
  s.message(line);
  s.waitButton();
  s.closeMessage();
}

export default [
  // A label of the game below the mod: this one takes its place.
  label('fixture:Town_Guide', (s) => {
    s.lockAll();
    s.facePlayer();
    say(s, text('demo-mod:Text_GuideRemix'));
    s.releaseAll();
    s.end();
  }),

  // The keeper is patched into the town's objects (patches.json).
  label('demo-mod:Town_Keeper', (s) => {
    s.lockAll();
    s.facePlayer();
    s.if(lt(SCENE, 1), (s) => {
      say(s, text('demo-mod:Text_KeeperNotYet'));
      s.releaseAll();
      s.end();
    });
    s.message(text('demo-mod:Text_KeeperAsk'));
    s.showYesNoMenu(RESULT); // writes 0 for YES
    s.closeMessage();
    s.if(
      eq(RESULT, 0),
      (s) => s.warp(map('demo-mod:HOLLOW'), 0, 16, 26, 0), // to tile 16, 26, looking up
      (s) => say(s, text('demo-mod:Text_KeeperStay')),
    );
    s.releaseAll();
    s.end();
  }),
];
