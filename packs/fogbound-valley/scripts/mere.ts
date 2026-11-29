// Mistmere (four ROM chunks: a lake ringed by grassy paths, in fog): where the dragon of the tale waits. Once the
// Stone of Dawn has woken it (quest 5), walking out on the old jetty brings it down: the lake churns, the camera turns
// to the water, a flash, and a Dragonite comes down out of the mist onto the jetty's end. Caught or defeated, it never comes
// back and the mist lifts; after a run or a blackout it waits over the water by the jetty's end. Corwin catches up.
//
// The encounter itself is one label, `fogbound-valley:Dragonite_Battle` (the `staticEncounters` record DRAGONITE).
import { eq, ge, item, label, not, type Script } from '@opensinnoh/script';
import {
  BATTLE,
  blackOut,
  CALM,
  CAMERA,
  clearOnceCalm,
  DIR,
  DRAGONITE,
  DRAGONITE_ENCOUNTER,
  f,
  find,
  flash,
  line,
  move,
  mv,
  PLAYER,
  pv,
  Q,
  QUEST,
  RESULT,
  ROUTE_210,
  RUMBLE,
  say,
  SE_WIND,
  SEQ_EV_LEGEND,
  t,
  zone,
} from './lib/common.ts';

/** The Dragonite over the water at the jetty's end (a species sprite: the HGSS add-on's Dragonite). */
const DRAGONITE_OBJECT = 1;
const CORWIN = 2;
const HIDE_DRAGONITE = f('FLAG_HIDE_DRAGONITE');
const HIDE_CORWIN = f('FLAG_HIDE_CORWIN_MERE');
const DRAGONITE_BATTLE = label('fogbound-valley:Dragonite_Battle');

/**
 * The Dragonite comes down out of the mist (`arrives`: in the flash it is there, high above the jetty's end, and it comes
 * down onto it), its picture and its cry.
 */
const dragonAppears = (s: Script, arrives: boolean) => {
  flash(
    s,
    arrives
      ? (s) => {
          s.clearFlag(HIDE_DRAGONITE);
          s.addObject(DRAGONITE_OBJECT);
          move(s, DRAGONITE_OBJECT, 'MV_DragoniteAloft');
        }
      : undefined,
  );
  if (arrives) move(s, DRAGONITE_OBJECT, 'MV_DragoniteDescend');
  s.drawPokemonPreview(DRAGONITE, 0);
  s.playCry(DRAGONITE, 0);
  s.waitCry();
  line(s, t('Text_DragonDescends'));
  s.closeMessage();
  s.removePokemonPreview();
};

export default [
  clearOnceCalm('fogbound-valley:Mistmere_OnTransition'),

  // Out on the jetty while the dragon is awake (a coord while VAR_FOGBOUND_QUEST is 5): the descent, once.
  label('fogbound-valley:Mistmere_Jetty', (s) => {
    s.if(not(HIDE_DRAGONITE), (s) => s.end());
    s.lockAll();
    // On the jetty's west plank, facing the lake.
    s.getPlayerMapPos(pv('VAR_0x8000'), pv('VAR_0x8001'));
    s.if(eq(pv('VAR_0x8000'), 30), (s) => move(s, PLAYER, 'MV_StepWest'), (s) => move(s, PLAYER, 'MV_FaceNorth'));
    say(s, t('Text_LakeChurns'));
    s.playCry(DRAGONITE, 0);
    s.waitCry();
    s.opensinnohPartyFollowerMovement(mv('MV_FollowerStartled'));
    s.scrCmd29f(RUMBLE);
    s.playMusic(SEQ_EV_LEGEND);
    s.getPlayerMapPos(pv('VAR_0x8000'), pv('VAR_0x8001'));
    s.addFreeCamera(pv('VAR_0x8000'), pv('VAR_0x8001'));
    move(s, CAMERA, 'MV_CameraToLake');
    dragonAppears(s, true);
    move(s, CAMERA, 'MV_CameraBack');
    s.restoreCamera();
    s.goTo(DRAGONITE_BATTLE);
  }),

  // The Dragonite waiting over the water (after a run from the battle, or a blackout): it can be met again.
  label('fogbound-valley:Mistmere_Dragonite', (s) => {
    s.lockAll();
    s.if(eq(QUEST, Q.AWAKE), (s) => {
      say(s, t('Text_DragonWatches'));
      s.playMusic(SEQ_EV_LEGEND);
      dragonAppears(s, false);
      s.goTo(DRAGONITE_BATTLE);
    });
    s.releaseAll();
    s.end();
  }),

  // The battle: Lv. 50, set moves, a Lum Berry and the legendary battle music (the static encounter). Caught or
  // defeated, it never comes back; after a run or a blackout it waits over the water.
  label(DRAGONITE_BATTLE.id, (s) => {
    s.opensinnohStaticBattle(DRAGONITE_ENCOUNTER);
    s.getBattleResult(RESULT);
    s.if(eq(RESULT, BATTLE.LOST), (s) => blackOut(s));
    s.if(eq(RESULT, BATTLE.DRAW), (s) => blackOut(s));
    s.if(ge(RESULT, BATTLE.FLED), (s) => {
      say(s, t('Text_DragoniteWaits'));
      s.playDefaultMusic();
      s.releaseAll();
      s.end();
    });
    s.if(eq(RESULT, BATTLE.WON), (s) => say(s, t('Text_DragoniteFlewOff')));
    // The mist lifts: the Dragonite is gone, a warm wind, the weather clears and the music turns calm.
    s.removeObject(DRAGONITE_OBJECT);
    s.setFlag(HIDE_DRAGONITE);
    s.setVarFromValue(QUEST, Q.DONE);
    s.setFlag(CALM);
    s.setFlag(f('FLAG_HIDE_CORWIN_VALLEY'));
    s.clearFlag(f('FLAG_HIDE_CORWIN_ROUTE_210'));
    s.playSe(SE_WIND);
    s.scrCmd0c3();
    say(s, t('Text_MistLifts'));
    s.playDefaultMusic();
    // Corwin runs up the jetty, then ahead to the elder.
    s.clearFlag(HIDE_CORWIN);
    s.addObject(CORWIN);
    move(s, CORWIN, 'MV_CorwinUpJetty');
    move(s, PLAYER, 'MV_FaceSouth');
    say(s, t('Text_CorwinBye'));
    move(s, CORWIN, 'MV_CorwinDownJetty');
    s.removeObject(CORWIN);
    s.setFlag(HIDE_CORWIN);
    s.releaseAll();
    s.end();
  }),

  find('fogbound-valley:Mistmere_RareCandy', item('platinum:ITEM_RARE_CANDY'), 1, f('FLAG_ITEM_RARE_CANDY')),

  // Back into the Fogwood by its northeast path; once the mist has lifted, the lakeside trail straight to Route 210.
  label('fogbound-valley:Mistmere_Exit', (s) => {
    s.lockAll();
    s.if(
      ge(QUEST, Q.DONE),
      (s) => s.warp(ROUTE_210, 0, 548, 525, DIR.RIGHT),
      (s) => s.warp(zone('FOGWOOD'), 0, 53, 33, DIR.DOWN),
    );
    s.releaseAll();
    s.end();
  }),
];
