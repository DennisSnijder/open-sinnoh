// The Silver Wing (docs/research/johto-expansion.md, J10, decision 4): the Radio Tower's director, who gave the Rainbow
// Wing, keeps the other feather for whoever met Ho-Oh, and calls about it. The Whirl Islands' monk and Lugia behind him
// run as HeartGold has them.
import { label, not, variable } from '@opensinnoh/script';
import { call, greet, hf, hv, line, say, t } from './lib/common.ts';

const SILVER_WING = 482;
/** HeartGold's flag for the Silver Wing in the Bag (its Kanto giver, scr_seq_T03_000, sets the same three). */
const GOT_SILVER_WING = hf('FLAG_UNK_094');
const MET_HO_OH = hf('FLAG_UNK_108');
/** Ho-Oh and Lugia set HeartGold's var for New Bark's shore to 3 (nobody holds the player back any more); 4: called. */
const SHORE = hv('VAR_SCENE_NEW_BARK_EAST_EXIT');

export default [
  label('johto:Call_Director', (s) => {
    s.setVarFromValue(SHORE, 4);
    s.if(GOT_SILVER_WING, (s) => s.end());
    call(s, t('Text_CallDirector'), t('Text_CallDirectorFeather'));
    s.releaseAll();
    s.end();
  }),

  label('johto:RadioTower_Director', (s) => {
    s.if(not(MET_HO_OH), (s) => s.goTo(label('hgss:scr_seq_D23R0105_002')));
    s.if(GOT_SILVER_WING, (s) => {
      greet(s);
      say(s, t('Text_DirectorLugia'));
      s.releaseAll();
      s.end();
    });
    greet(s);
    s.bufferPlayerName(0);
    line(s, t('Text_DirectorFeather'));
    s.setVarFromValue(variable('hgss:var/32772'), SILVER_WING);
    s.setVarFromValue(variable('hgss:var/32773'), 1);
    s.callCommonScript(label('hgss:scr_seq_0003_033'));
    s.setFlag(GOT_SILVER_WING);
    s.clearFlag(hf('FLAG_HIDE_WHIRL_ISLAND_LUGIA'));
    s.setFlag(hf('FLAG_HIDE_WHIRL_ISLANDS_BOTTOM_KIMONO_GIRLS'));
    say(s, t('Text_DirectorLugia'));
    s.releaseAll();
    s.end();
  }),
];
