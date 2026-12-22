// Elm's errand (docs/research/johto-expansion.md, J2): HeartGold's scenes at Mr. Pokémon's house, in Cherrygrove and in
// the lab run as they are; these replace what does not fit a Champion with a Pokétch: Professor Oak's part (no
// Pokédex, no Pokégear number), the forced phone calls, and the new trainer's follow-ups of the police scene.
import { eq, item, label, movement, type Script, type Text } from '@opensinnoh/script';
import { hf, HG_SE_RING, hv, J, JOHTO, line, PLAYER, RESULT, say, t, v } from './lib/common.ts';

const HOUSE = 'hgss:scr_seq_R30R0201';
const OAK = 1;
/** HeartGold's SEQ_GS_OHKIDO (Professor Oak) and SEQ_SE_DP_KAIDAN2 (someone leaving). */
const HG_MUSIC_OAK = 1067;
const SE_LEAVE = 1538;
const VS_RECORDER = item('platinum:ITEM_VS_RECORDER');

/** A call on the Pokétch: it rings twice, then the lines. */
function call(s: Script, ...lines: Text[]): void {
  s.lockAll();
  for (let i = 0; i < 2; i++) {
    s.playSe(HG_SE_RING);
    s.waitSe(HG_SE_RING);
  }
  s.bufferPlayerName(0);
  lines.forEach((l, i) => (i < lines.length - 1 ? line(s, l) : say(s, l)));
}

export default [
  // A trip begun before the errand existed (0.1.0): Mr. Pokémon is back.
  label('johto:Call_ErrandReady', (s) => {
    call(s, t('Text_CallElmBack'), t('Text_CallElmErrand'));
    s.setVarFromValue(JOHTO, J.ERRAND);
    s.releaseAll();
    s.end();
  }),

  // Mr. Pokémon has given the egg and healed the party; Oak, by the window, comes over. HeartGold's story moves on.
  label(`${HOUSE}/off_2e8`, (s) => {
    const move = (who: number, name: string) => {
      s.applyMovement(who, movement(`${HOUSE}/${name}`));
      s.waitMovement();
    };
    s.playMusic(HG_MUSIC_OAK);
    move(OAK, 'mv_424');
    move(PLAYER, 'mv_414');
    s.bufferPlayerName(0);
    say(s, t('Text_OakHello'));
    move(OAK, 'mv_438');
    say(s, t('Text_OakPokemon'));
    move(OAK, 'mv_444');
    line(s, t('Text_OakPokedex'));
    say(s, t('Text_OakBye'));
    move(OAK, 'mv_450');
    s.playSe(SE_LEAVE);
    s.removeObject(OAK);
    s.waitSe(SE_LEAVE);
    s.fadeOutBgm(0, 30);
    s.stopMusic(0);
    s.playDefaultMusic();
    s.setFlag(hf('FLAG_HIDE_MR_POKEMONS_HOUSE_OAK'));
    s.setFlag(hf('FLAG_HIDE_NEW_BARK_RIVAL'));
    s.clearFlag(hf('FLAG_HIDE_CHERRYGROVE_RIVAL'));
    s.clearFlag(hf('FLAG_HIDE_ELMS_LAB_OFFICER'));
    s.setVarFromValue(hv('VAR_SCENE_MR_POKEMONS_HOUSE'), 1);
    s.setVarFromValue(hv('VAR_SCENE_ROUTE_30_OW'), 2);
    s.setVarFromValue(hv('VAR_SCENE_CHERRYGROVE_CITY_OW'), 3);
    s.setVarFromValue(hv('VAR_SCENE_ELMS_LAB'), 3);
    s.releaseAll();
    s.end();
  }),

  // Out of the house: something has happened at the lab.
  label('johto:Call_ElmPanic', (s) => {
    call(s, t('Text_CallElmPanic'));
    s.setFlag(hf('FLAG_GOT_ELMS_PANIC_CALL'));
    s.setVarFromValue(hv('VAR_SCENE_ROUTE_30_OW'), 3);
    s.releaseAll();
    s.end();
  }),

  // The thief is named and Elm has the egg (HeartGold's scene): Route 30 opens north. What the scene starts for a new
  // trainer does not run: the friend's catching lesson on Route 29 and Mom's call.
  label('johto:ElmsLab_ErrandDone', (s) => {
    s.setFlag(hf('FLAG_HIDE_ROUTE_29_FRIEND'));
    s.setFlag(hf('FLAG_HIDE_ROUTE_29_MARILL'));
    s.setVarFromValue(hv('VAR_UNK_408B'), 0);
    s.setVarFromValue(hv('VAR_SCENE_ROUTE_30_PHONE_CALL'), 0);
    s.setVarFromValue(v('VAR_ROUTE_30_NORTH'), 1);
    s.setVarFromValue(JOHTO, J.ERRAND_DONE);
    s.end();
  }),

  // The friend waits in Violet's gatehouse with a Vs. Recorder; a trainer who has one (Sinnoh's) walks on.
  label('johto:Gatehouse_Friend', (s) => {
    s.checkItem(VS_RECORDER, 1, RESULT);
    s.if(eq(RESULT, 0), (s) => s.goTo(label('hgss:scr_seq_R31R0101_000')));
    s.setVarFromValue(hv('VAR_UNK_4132'), 1);
    s.end();
  }),
];
