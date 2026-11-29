// The player's home and the inn: Mum wakes you on the festival day and rests your companions; the inn's keeper
// rests them too, and its stall sells supplies.
import { eq, label } from '@opensinnoh/script';
import { fanfare, RESULT, S, say, SOUND, STORY, t, talk, v, YES } from './lib/common.ts';

const PARTY = v('VAR_0x8006');

export default [
  // The first morning: Mum calls from the table (object 0) as the player gets up.
  label('demo:Home_Wake', (s) => {
    s.lockAll();
    say(s, t('Home_Text_Wake'));
    s.setVarFromValue(STORY, S.AWAKE);
    s.releaseAll();
    s.end();
  }),

  label('demo:Home_Mum', (s) =>
    talk(s, (s) => {
      s.switch(STORY, {
        [S.COMPANION]: (s) => say(s, t('Home_Text_Mum2')),
        [S.SPARK]: (s) => say(s, t('Home_Text_Mum3')),
        [S.LIT]: (s) => say(s, t('Home_Text_Mum4')),
      }, (s) => {
        say(s, t('Home_Text_Mum1'));
        s.releaseAll();
        s.end();
      });
      // With a companion along, she rests the party.
      s.healParty();
      fanfare(s, SOUND.FANFARE_HEAL, t('Home_Text_MumRested'));
    }),
  ),

  // After a lost battle the player wakes up at home.
  label('demo:Home_BlackOutRecover', (s) => {
    s.lockAll();
    s.healParty();
    say(s, t('Home_Text_BlackOut'));
    s.releaseAll();
    s.end();
  }),

  label('demo:Inn_Keeper', (s) =>
    talk(s, (s) => {
      s.message(t('Inn_Text_Welcome'));
      s.showYesNoMenu(RESULT);
      s.if(eq(RESULT, YES), (s) => {
        s.closeMessage();
        s.countPartyNonEggs(PARTY);
        s.playPokecenterHealingAnimation(PARTY);
        s.healParty();
        say(s, t('Inn_Text_Rested'));
      }, (s) => say(s, t('Inn_Text_Bye')));
    }),
  ),

  label('demo:Inn_Clerk', (s) =>
    talk(s, (s) => {
      s.message(t('Inn_Text_Clerk'));
      s.closeMessageWithoutErasing();
      s.pokeMartCommon(1);
    }),
  ),

  label('demo:Inn_Traveler', (s) => talk(s, (s) => s.if(eq(STORY, S.LIT), (s) => say(s, t('Inn_Text_TravelerAfter')), (s) => say(s, t('Inn_Text_Traveler'))))),
];
