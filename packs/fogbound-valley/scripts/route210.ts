// Route 210 north: the old storyteller at the end of a misty nook (patched into the zone's objects) keeps the way
// into the valley. He opens it once the Celestic Town story is over (VAR_CELESTIC_TOWN_STATE is 2 after Cynthia's
// last scene there); his lines follow the quest. Corwin waits beside him once the mist has lifted.
import { eq, ge, label, lt, ne, poketchApp, type Script } from '@opensinnoh/script';
import { CELESTIC, DIR, DRACO_PLATE, f, FANFARE_ITEM, line, pv, Q, QUEST, RESULT, say, SE_SELECT, t, YES, zone } from './lib/common.ts';

const HAS_COMPASS = f('FLAG_HAS_COMPASS');
// The Mist Compass, the elder's heirloom: lent when the quest starts, given back in the epilogue. A Pokétch app of the
// mod (data.json `poketchApps`, poketch/compass.ts), given and taken here; FLAG_HAS_COMPASS keeps what the lines say.
const COMPASS = poketchApp('fogbound-valley:MIST_COMPASS');
const COMPASS_GIVE = label('fogbound-valley:Compass_Give');
const COMPASS_RETURN = label('fogbound-valley:Compass_Return');

/** Into the mist: the Mistward Path's east end, facing west; once the dragon is settled, straight to the quiet glade. */
const enterValley = (s: Script) =>
  s.if(
    ge(QUEST, Q.DONE),
    (s) => s.warp(zone('FOGBOUND_VALLEY'), 0, 16, 20, DIR.UP),
    (s) => s.warp(zone('MISTWARD_PATH'), 0, 59, 48, DIR.LEFT),
  );

export default [
  label('fogbound-valley:Route210North_Elder', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    s.if(lt(CELESTIC, 2), (s) => {
      say(s, t('Text_ElderNotYet'));
      s.releaseAll();
      s.end();
    });
    s.switch(
      QUEST,
      {
        0: (s) => {
          line(s, t('Text_ElderLegend'));
          s.message(t('Text_ElderAsk'));
        },
        [Q.SENT]: (s) => {
          line(s, t('Text_ElderLost'));
          s.message(t('Text_ElderAgain'));
        },
        [Q.DONE]: (s) => {
          s.bufferPlayerName(0);
          line(s, t('Text_ElderThanks'));
          s.call(COMPASS_RETURN);
          line(s, t('Text_ElderGift'));
          s.opensinnohSetVarFromRecord(pv('VAR_0x8004'), DRACO_PLATE);
          s.setVarFromValue(pv('VAR_0x8005'), 1);
          s.callCommonScript(label('platinum:CommonScript_AddItemQuantityNoLineFeed'));
          s.setVarFromValue(QUEST, Q.REWARDED);
          line(s, t('Text_ElderAfter'));
          s.message(t('Text_ElderVisit'));
        },
        [Q.REWARDED]: (s) => {
          line(s, t('Text_ElderAfter'));
          s.message(t('Text_ElderVisit'));
        },
      },
      (s) => {
        s.if(ge(QUEST, Q.AWAKE), (s) => line(s, t('Text_ElderDragon')), (s) => line(s, t('Text_ElderStones')));
        s.message(t('Text_ElderAgain'));
      },
    );
    s.showYesNoMenu(RESULT);
    s.if(ne(RESULT, YES), (s) => {
      s.if(eq(QUEST, 0), (s) => line(s, t('Text_ElderStay')));
      s.closeMessage();
      s.releaseAll();
      s.end();
    });
    s.closeMessage();
    s.if(eq(QUEST, 0), (s) => {
      s.call(COMPASS_GIVE);
      s.setVarFromValue(QUEST, Q.SENT);
    });
    enterValley(s);
    s.releaseAll();
    s.end();
  }),

  label(COMPASS_GIVE.id, (s) => {
    line(s, t('Text_CompassLend'));
    s.bufferPlayerName(0);
    s.playFanfare(FANFARE_ITEM);
    s.message(t('Text_CompassReceived'));
    s.waitFanfare();
    s.waitButton();
    s.setFlag(HAS_COMPASS);
    s.opensinnohGivePoketchApp(COMPASS);
    say(s, t('Text_CompassLendAfter'));
    s.return();
  }),

  label(COMPASS_RETURN.id, (s) => {
    line(s, t('Text_CompassAsk'));
    s.bufferPlayerName(0);
    s.playSe(SE_SELECT);
    line(s, t('Text_CompassReturned'));
    s.clearFlag(HAS_COMPASS);
    s.opensinnohTakePoketchApp(COMPASS);
    s.return();
  }),

  label('fogbound-valley:Route210North_Corwin', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    say(s, t('Text_CorwinRoute210'));
    s.releaseAll();
    s.end();
  }),
];
