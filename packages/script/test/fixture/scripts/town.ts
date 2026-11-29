import { label, movement } from '@opensinnoh/script';
import { RESULT, say, t, talk, v } from './lib/common.ts';

const GUIDE = 0;
const PLAYER = 255;

const choose = label('fixture:Town_GuideScene_Choose', (s) => {
  s.startChooseStarterScene();
  s.message(t('Text_GuideConfirm'));
  s.showYesNoMenu(RESULT);
  s.closeMessage();
  s.compareVarToValue(RESULT, 1);
  s.goToIf('eq', label('fixture:Town_GuideScene_Choose')); // itself (`choose` is not defined until label() returns)
  s.saveChosenStarter();
  s.getPlayerStarterSpecies(RESULT);
  s.givePokemon(RESULT, 5, 0, RESULT);
  s.bufferPlayerName(0);
  say(s, t('Text_GuideDone'));
  s.applyMovement(GUIDE, movement('fixture:MV_GUIDE_LEAVE'));
  s.waitMovement();
  s.setVarFromValue(v('VAR_SCENE'), 1);
  s.releaseAll();
  s.end();
});

export default [
  label('fixture:Town_OnTransition', (s) => {
    s.setVarFromValue(v('VAR_OBJ_GFX_ID_0'), 3);
    s.addVar(v('VAR_MAP_LOCAL_0'), 1);
    s.end();
  }),
  label('fixture:Town_GuideScene', (s) => {
    s.lockAll();
    s.applyMovement(GUIDE, movement('fixture:MV_GUIDE_APPROACH'));
    s.applyMovement(PLAYER, movement('fixture:MV_PLAYER_FACE_EAST'));
    s.waitMovement();
    s.message(t('Text_GuideStop'));
    s.waitButton();
    say(s, t('Text_GuideChoose'));
    s.goTo(choose);
  }),
  choose,
  talk('Town_Guide', t('Text_GuideIdle'), { face: true }),
];
