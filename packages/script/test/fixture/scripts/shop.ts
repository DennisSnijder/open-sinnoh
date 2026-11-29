import { label } from '@opensinnoh/script';
import { RESULT, say, t, v } from './lib/common.ts';

const healerNo = label('fixture:Shop_Healer_No', (s) => {
  say(s, t('Text_HealerBye'));
  s.releaseAll();
  s.end();
});

export default [
  label('fixture:Shop_Clerk', (s) => {
    s.lockAll();
    s.facePlayer();
    s.message(t('Text_ClerkHello'));
    s.closeMessageWithoutErasing();
    s.pokeMartCommon(1);
    s.releaseAll();
    s.end();
  }),
  label('fixture:Shop_Healer', (s) => {
    s.lockAll();
    s.facePlayer();
    s.message(t('Text_HealerAsk'));
    s.showYesNoMenu(RESULT);
    s.compareVarToValue(RESULT, 0);
    s.goToIf('ne', healerNo);
    s.countPartyNonEggs(v('VAR_0x8006'));
    s.playPokecenterHealingAnimation(v('VAR_0x8006'));
    s.healParty();
    say(s, t('Text_HealerDone'));
    s.releaseAll();
    s.end();
  }),
  healerNo,
];
