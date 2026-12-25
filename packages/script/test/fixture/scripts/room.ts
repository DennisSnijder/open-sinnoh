import { label } from '@opensinnoh/script';
import { f, say, t, talk, v } from './lib/common.ts';

const TALKED = f('FLAG_TALKED_TO_HELPER');

// The fixture names its branch label, so this one is a label of its own rather than an s.if.
const helperAgain = label('fixture:Room_Helper_Again', (s) => {
  say(s, t('Text_HelperAgain'));
  s.releaseAll();
  s.end();
});

export default [
  label('fixture:Room_OnFrame_Intro', (s) => {
    s.lockAll();
    s.setVarFromValue(v('VAR_ROOM_INTRO'), 1);
    say(s, t('Text_RoomIntro'));
    s.releaseAll();
    s.end();
  }),
  label('fixture:Room_Helper', (s) => {
    s.lockAll();
    s.facePlayer();
    s.checkFlag(TALKED);
    s.goToIf('eq', helperAgain);
    s.setFlag(TALKED);
    s.bufferPlayerName(0);
    say(s, t('Text_HelperHello'));
    s.releaseAll();
    s.end();
  }),
  helperAgain,
  label('fixture:Room_BlackOutRecover', (s) => {
    s.lockAll();
    s.fadeScreen(6, 1, 1, 0);
    s.waitFadeScreen();
    s.healParty();
    say(s, t('Text_BlackOutRecover'));
    s.releaseAll();
    s.end();
  }),
  talk('Room_TV', t('Text_TvShow')),
];
