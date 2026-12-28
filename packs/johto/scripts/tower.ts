// Team Rocket in the Radio Tower and the Ice Path (docs/research/johto-expansion.md, J9): Goldenrod, the tower, its
// underground, Route 44 and the Ice Path run as HeartGold has them. These replace the phone call that starts it and a
// second Waterfall, and hold back the Bell Tower's stairs, which the director's feather would open.
import { eq, item, label, movement, type Script } from '@opensinnoh/script';
import { call, f, greet, hf, hv, mv, PLAYER, RESULT, SE_SELECT, say, t } from './lib/common.ts';

const HM07 = item('platinum:ITEM_HM07');
const HM_BALL = 0;
const SAGE = 0;
/** VAR_SCENE_ROCKET_TAKEOVER: the Rockets are in Goldenrod. */
const TAKEOVER_BEGUN = 2;
/** VAR_UNK_4100: the man on the Ice Path has had his say about his HM. */
const OWNER_DONE = 1;
const TOWER_1F = 'hgss:scr_seq_D17R0101';

/** The sage by the Bell Tower's stairs: HeartGold's own scene without the Rainbow Wing, another line with it. */
const bellTower = (name: string, notice: string, back: string) =>
  label(`johto:${name}`, (s) => {
    s.if(hf('FLAG_UNK_093'), (s) => {
      s.lockAll();
      s.applyMovement(SAGE, movement(`${TOWER_1F}/${notice}`));
      s.waitMovement();
      say(s, t('Text_BellTowerWing'));
      s.applyMovement(PLAYER, mv(back));
      s.waitMovement();
      s.releaseAll();
      s.end();
    });
    s.goTo(label(`${TOWER_1F}_001`));
  });

const hiker = (s: Script) => say(s, t('Text_BlackthornClosed'));

export default [
  // Four of the middle Badges won (HeartGold's scr_seq_T28_005, T26_002 and the end of T24_006): Elm has heard the radio.
  label('johto:Call_ElmRadioTower', (s) => {
    call(s, t('Text_CallElmTower'), t('Text_CallElmTowerRocket'));
    s.setVarFromValue(hv('VAR_SCENE_ROCKET_TAKEOVER'), TAKEOVER_BEGUN);
    s.setFlag(hf('FLAG_UNK_0C5'));
    s.setFlag(hf('FLAG_ROCKET_TAKEOVER_ACTIVE'));
    s.if(eq(hv('VAR_UNK_40F8'), 0), (s) => s.setVarFromValue(hv('VAR_UNK_40F8'), 2));
    s.setVarFromValue(hv('VAR_MIDGAME_BADGES'), 5);
    s.releaseAll();
    s.end();
  }),
  // The HM on the ice, for a trainer who has Waterfall from Sinnoh: it goes back to the man who dropped it.
  label('johto:IcePath_Waterfall', (s) => {
    s.checkItem(HM07, 1, RESULT);
    s.if(eq(RESULT, 0), (s) => s.goTo(label('hgss:scr_seq_0141_149')));
    s.playSe(SE_SELECT);
    s.lockAll();
    say(s, t('Text_WaterfallHm'));
    s.setFlag(hf('FLAG_HIDE_ITEMBALL_D39R0101_HM07'));
    s.removeObject(HM_BALL);
    s.setFlag(f('FLAG_RETURNED_WATERFALL'));
    s.setVarFromValue(hv('VAR_UNK_4100'), OWNER_DONE);
    s.releaseAll();
    s.end();
  }),
  label('johto:IcePath_WaterfallOwner', (s) => {
    s.if(f('FLAG_RETURNED_WATERFALL'), (s) => {
      greet(s);
      say(s, t('Text_WaterfallThanks'));
      s.releaseAll();
      s.end();
    });
    s.goTo(label('hgss:scr_seq_D39R0101_000'));
  }),
  // The Ice Path's way out to Blackthorn City (J10).
  label('johto:IcePath_Hiker', (s) => {
    greet(s);
    hiker(s);
    s.releaseAll();
    s.end();
  }),
  label('johto:Edge_Blackthorn', (s) => {
    s.lockAll();
    hiker(s);
    s.applyMovement(PLAYER, mv('MV_StepNorth'));
    s.waitMovement();
    s.releaseAll();
    s.end();
  }),
  bellTower('Edge_BellTowerNorth', 'mv_2d8', 'MV_StepSouth'),
  bellTower('Edge_BellTowerWest', 'mv_2e0', 'MV_StepEast'),
];
