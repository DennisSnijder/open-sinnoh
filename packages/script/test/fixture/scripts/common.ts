import { label } from '@opensinnoh/script';
import { f, say, t, talk, v } from './lib/common.ts';

const pc = (id: string, boxMode: number) =>
  label(`fixture:${id}`, (s) => {
    s.lockAll();
    say(s, t('Text_Pc'));
    s.openPokemonStorage(boxMode);
    s.releaseAll();
    s.end();
  });

export default [
  label('fixture:NewGame_Init', (s) => {
    s.setFlag(f('FLAG_NEW_GAME_DONE'));
    s.end();
  }),
  talk('Common_RepelWoreOff', t('CommonStrings_Text_RepelsEffectWoreOff')),
  label('fixture:Common_HatchEgg', (s) => {
    s.lockAll();
    s.message(t('CommonStrings_Text_Oh'));
    s.waitAbPress();
    s.closeMessage();
    s.hatchEgg();
    s.releaseAll();
    s.end();
  }),
  label('fixture:Common_PoisonFainted', (s) => {
    s.lockAll();
    s.getPartyCount(v('VAR_0x8004'));
    s.setVarFromValue(v('VAR_0x8005'), 0);
    s.goTo(label('fixture:Common_PoisonFainted_Next'));
  }),
  label('fixture:Common_PoisonFainted_Next', (s) => {
    s.survivePoison(v('VAR_RESULT'), v('VAR_0x8005'));
    s.addVar(v('VAR_0x8005'), 1);
    s.compareVarToVar(v('VAR_0x8005'), v('VAR_0x8004'));
    s.goToIf('ne', label('fixture:Common_PoisonFainted_Next'));
    s.message(t('CommonStrings_Text_PokemonSurvivedThePoisoning'));
    s.waitButton();
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),
  pc('Common_PC', 2),
  pc('Common_PC_Compare', 4),
  talk('Common_TV', t('Text_Tv')),
  talk('Common_TownMap', t('Text_TownMap')),
  talk('Common_Bookshelf', t('Text_Bookshelf')),
  talk('Common_TrashCan', t('Text_TrashCan')),
];
