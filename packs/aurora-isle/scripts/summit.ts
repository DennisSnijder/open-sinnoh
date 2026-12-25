// The top of the island. With the three lanterns lit the ice on the stairs is gone and Froslass waits by the great lamp:
// she is fought or caught (a run or a loss leaves her there), the lamp burns, and in a white flash it is night
// (SUMMIT_NIGHT: the same ground under another sky). The way down leads to the island as it stays from then on.
import { encounter, eq, ge, item, label, species } from '@opensinnoh/script';
import {
  BATTLE, blackOut, DIR, done, f, give, line, lookUp, move, own, PLAYER, Q, QUEST, RESULT, RUMBLE, say, SE_SPARKLE, SE_WIND, SEQ_EV_LEGEND, shore, t, veil, zone,
} from './lib/common.ts';

const [LINNEA, FROSLASS, LAMP] = [2, 5, 24];
const HIDDEN = f('FLAG_HIDE_FROSLASS');
const FROSLASS_SPECIES = species('platinum:SPECIES_FROSLASS');
const FIGHT = label(own('Summit_Battle'));

export default [
  // Off the top of the stairs, while the quest stands at the three lit lanterns.
  label(own('Summit'), (s) => {
    s.lockAll();
    move(s, PLAYER, 'FaceUp');
    s.if(HIDDEN, (s) => {
      say(s, t('SummitCold'));
      s.playSe(SE_WIND);
      veil(s, 'white', (s) => {
        s.clearFlag(HIDDEN);
        s.addObject(FROSLASS);
      });
    });
    s.goTo(FIGHT);
  }),
  label(own('Froslass'), (s) => {
    s.lockAll();
    s.goTo(FIGHT);
  }),

  label(FIGHT.id, (s) => {
    s.playMusic(SEQ_EV_LEGEND);
    say(s, t('SummitGaze'));
    s.playCry(FROSLASS_SPECIES, 0);
    s.waitCry();
    s.opensinnohStaticBattle(encounter(own('FROSLASS')));
    s.getBattleResult(RESULT);
    s.if(eq(RESULT, BATTLE.LOST), (s) => blackOut(s));
    s.if(eq(RESULT, BATTLE.DRAW), (s) => blackOut(s));
    s.if(ge(RESULT, BATTLE.FLED), (s) => {
      say(s, t('SummitWaits'));
      s.playDefaultMusic();
      done(s);
    });
    s.if(
      eq(RESULT, BATTLE.CAUGHT),
      (s) => {
        s.setFlag(f('FLAG_CAUGHT'));
        s.removeObject(FROSLASS);
        say(s, t('SummitCaught'));
      },
      (s) => {
        line(s, t('SummitGone'));
        s.closeMessage();
        s.playSe(SE_WIND);
        s.removeObject(FROSLASS);
      },
    );
    s.setFlag(HIDDEN);
    s.setVarFromValue(QUEST, Q.SETTLED);
    s.scrCmd29f(RUMBLE);
    s.clearFlag(f('FLAG_TOWER_DARK'));
    s.addObject(LAMP);
    s.playSe(SE_SPARKLE);
    say(s, t('LampLights'));
    veil(s, 'white', (s) => s.warp(zone('SUMMIT_NIGHT'), 0, ...shore(31, 19), DIR.UP));
    done(s);
  }),

  // The aurora, the first time (onFrame while the quest stands at the settled summit).
  label(own('Night_Scene'), (s) => {
    s.lockAll();
    s.waitTime(90, RESULT);
    move(s, LINNEA, 'LinneaUp');
    say(s, t('LinneaSummit'));
    s.waitTime(60, RESULT);
    say(s, t('LinneaSky'));
    s.waitTime(45, RESULT);
    line(s, t('LinneaGift'));
    give(s, item('platinum:ITEM_DAWN_STONE'));
    say(s, t('LinneaStay'));
    s.setVarFromValue(QUEST, Q.SEEN);
    done(s);
  }),
  label(own('Night_Linnea'), (s) => {
    s.lockAll();
    say(s, t('LinneaStay'));
    done(s);
  }),
  // Down the stairs, and the night is over.
  label(own('Night_Down'), (s) => {
    s.lockAll();
    lookUp(s);
    veil(s, 'black', (s) => {
      say(s, t('Downstairs'));
      s.warp(zone('ISLE_LIT'), 0, ...shore(30, 28), DIR.DOWN);
    });
    done(s);
  }),

  label(own('NightVisit'), (s) => {
    s.lockAll();
    say(s, t('NightVisit'));
    s.playCry(FROSLASS_SPECIES, 0);
    s.waitCry();
    done(s);
  }),
];
