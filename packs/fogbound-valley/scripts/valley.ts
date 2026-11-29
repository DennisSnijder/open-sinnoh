// The Fogbound Valley (one ROM chunk, Fullmoon Island's glade, in fog): Corwin, lost by the pond; three shrine
// stones (Dusk in the west, Noon in the north, Dawn in the east) read in the tale's order, the day run backward;
// a Galactic Grunt to battle or leave be. The Stone of Dawn wakes the dragon: a roar, the ground shakes, the
// camera turns to the pond, a flash, and a Dragonite comes down out of the mist. Once it is caught or defeated
// the mist lifts for good (the map's onTransition keeps the weather clear on every later visit).
//
// Seams for later features: the stones are objects 3–5 (their labels `fogbound-valley:FogboundValley_Stone*`)
// and the next one to read follows VAR_FOGBOUND_QUEST (2 Dusk, 3 Noon, 4 Dawn): what a Pokétch app pointing
// at the next stone reads. The finale is `fogbound-valley:FogboundValley_Finale` at the pond (16,15), and the
// encounter itself is one label, `fogbound-valley:Dragonite_Battle` (the `staticEncounters` record DRAGONITE).
import { eq, ge, label, map, movement, ne, not, trainer, type Script, type Text } from '@opensinnoh/script';
import { CAMERA, DRAGONITE, DRAGONITE_ENCOUNTER, f, flash, line, pv, PLAYER, Q, QUEST, RESULT, RUMBLE, say, SE_SELECT, SE_SPARKLE, SE_WIND, SEQ_EV_LEGEND, t, YES } from './lib/common.ts';

const CORWIN = 1;
const GRUNT = 2;
/**
 * The Dragonite on the pond (a species sprite: the HGSS add-on's Dragonite when imported, else invisible, so the
 * preview window shows it either way). Shown from its descent until it is caught or defeated.
 */
const DRAGONITE_OBJECT = 6;
const HIDE_DRAGONITE = f('FLAG_HIDE_DRAGONITE');
const HIDE_CORWIN = f('FLAG_HIDE_CORWIN_VALLEY');
const HIDE_CORWIN_ROUTE_210 = f('FLAG_HIDE_CORWIN_ROUTE_210');
const HIDE_GRUNT = f('FLAG_HIDE_GRUNT');
/** Set once the dragon is settled: the valley's calm music (the zone's `altMusic`). */
const CALM = f('FLAG_VALLEY_CALM');
const GRUNT_TRAINER = trainer('fogbound-valley:TRAINER_GALACTIC_GRUNT_FOGBOUND_VALLEY');
const mv = (name: string) => movement(`fogbound-valley:${name}`);
/** Decomp TIMEOFDAY_NIGHT: get_time_of_day's night and late night. */
const NIGHT = 3;
/** Decomp BATTLE_RESULT_* (get_battle_result). */
const BATTLE = { WON: 1, LOST: 2, DRAW: 3, CAUGHT: 4, FLED: 5, ENEMY_FLED: 6 } as const;

const FINALE = label('fogbound-valley:FogboundValley_Finale');
const DRAGONITE_BATTLE = label('fogbound-valley:Dragonite_Battle');

const move = (s: Script, who: number, name: string) => {
  s.applyMovement(who, mv(name));
  s.waitMovement();
};

/** The Dragonite comes down out of the mist (`arrives`: onto the pond, in the flash), its picture and its cry. */
const dragonAppears = (s: Script, arrives: boolean) => {
  flash(s, arrives ? (s) => (s.clearFlag(HIDE_DRAGONITE), s.addObject(DRAGONITE_OBJECT)) : undefined);
  s.drawPokemonPreview(DRAGONITE, 0);
  s.playCry(DRAGONITE, 0);
  s.waitCry();
  line(s, t('Text_DragonDescends'));
  s.closeMessage();
  s.removePokemonPreview();
};

/**
 * A shrine stone: its title, then its verse when the tale reaches it (`at`: the quest state that reads it), the
 * verse again once read, or words lost in the mist out of order. The Stone of Dawn wakes the dragon (`then`).
 */
const stone = (name: string, title: Text, verse: Text, at: number, then?: (s: Script) => void) =>
  label(`fogbound-valley:FogboundValley_Stone${name}`, (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    line(s, title);
    s.if(eq(QUEST, at), (s) => {
      line(s, verse);
      s.playSe(SE_SPARKLE);
      say(s, t('Text_StoneGlows'));
      s.setVarFromValue(QUEST, at + 1);
      if (then) return then(s);
      s.releaseAll();
      s.end();
    });
    s.if(ge(QUEST, at + 1), (s) => {
      line(s, verse);
      say(s, t('Text_StoneStillGlows'));
    }, (s) => say(s, t('Text_StoneFaded')));
    s.releaseAll();
    s.end();
  });

export default [
  // Once the dragon is settled the mist stays lifted on every visit (a loaded save keeps its weather).
  label('fogbound-valley:FogboundValley_OnTransition', (s) => {
    s.if(ge(QUEST, Q.DONE), (s) => s.scrCmd0c3());
    s.end();
  }),

  // The first steps into the mist: the path closes behind, and Corwin finds the player.
  label('fogbound-valley:FogboundValley_Arrival', (s) => {
    s.lockAll();
    s.getTimeOfDay(RESULT);
    s.if(ge(RESULT, NIGHT), (s) => say(s, t('Text_ArriveNight')), (s) => say(s, t('Text_ArriveDay')));
    move(s, CORWIN, 'MV_CorwinApproach');
    say(s, t('Text_CorwinFound'));
    move(s, CORWIN, 'MV_CorwinReturn');
    s.setVarFromValue(QUEST, Q.FOUND);
    s.releaseAll();
    s.end();
  }),

  label('fogbound-valley:FogboundValley_Corwin', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    s.if(ge(QUEST, Q.DONE), (s) => say(s, t('Text_CorwinBye')), (s) => {
      s.if(eq(QUEST, Q.AWAKE), (s) => say(s, t('Text_CorwinWaiting')), (s) => say(s, t('Text_CorwinHint')));
    });
    s.releaseAll();
    s.end();
  }),

  stone('Dusk', t('Text_StoneDuskTitle'), t('Text_StoneDusk'), Q.FOUND),
  stone('Noon', t('Text_StoneNoonTitle'), t('Text_StoneNoon'), Q.DUSK),
  stone('Dawn', t('Text_StoneDawnTitle'), t('Text_StoneDawn'), Q.NOON, (s) => s.goTo(FINALE)),

  // The dragon wakes: a distant roar and the ground shaking (the following Pokémon, if one is out, starts and turns
  // to the pond), Corwin's call (and the Grunt's exit, if he is still here), the camera turning to the pond, and the
  // Dragonite coming down.
  label(FINALE.id, (s) => {
    s.playCry(DRAGONITE, 0);
    s.waitCry();
    s.opensinnohPartyFollowerMovement(mv('MV_FollowerStartled'));
    s.scrCmd29f(RUMBLE);
    move(s, PLAYER, 'MV_Exclaim');
    say(s, t('Text_Roar'));
    s.playMusic(SEQ_EV_LEGEND);
    move(s, CORWIN, 'MV_Exclaim');
    say(s, t('Text_CorwinLook'));
    s.if(not(HIDE_GRUNT), (s) => {
      move(s, GRUNT, 'MV_GruntStartled');
      say(s, t('Text_GruntFlee'));
      s.fadeScreen(6, 1, 0, 0);
      s.waitFadeScreen();
      s.removeObject(GRUNT);
      s.setFlag(HIDE_GRUNT);
      s.fadeScreen(6, 1, 1, 0);
      s.waitFadeScreen();
    });
    move(s, PLAYER, 'MV_FaceWest');
    s.getPlayerMapPos(pv('VAR_0x8000'), pv('VAR_0x8001'));
    s.addFreeCamera(pv('VAR_0x8000'), pv('VAR_0x8001'));
    move(s, CAMERA, 'MV_CameraToPond');
    dragonAppears(s, true);
    move(s, CAMERA, 'MV_CameraBack');
    s.restoreCamera();
    s.goTo(DRAGONITE_BATTLE);
  }),

  // The pond: while the dragon waits there (after a run from the battle, or a blackout) it can be met again.
  label('fogbound-valley:FogboundValley_Pond', (s) => {
    s.lockAll();
    s.if(eq(QUEST, Q.AWAKE), (s) => {
      say(s, t('Text_PondMist'));
      s.playMusic(SEQ_EV_LEGEND);
      dragonAppears(s, false);
      s.goTo(DRAGONITE_BATTLE);
    });
    s.if(ge(QUEST, Q.DONE), (s) => say(s, t('Text_PondCalm')), (s) => say(s, t('Text_PondStill')));
    s.releaseAll();
    s.end();
  }),

  // The battle: Lv. 50, set moves, a Lum Berry and the legendary battle music (the static encounter). Caught or
  // defeated, it never comes back; after a run or a blackout it waits over the pond.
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
    // The mist lifts: the Dragonite is gone from the pond, a warm wind, the weather clears and the valley's music turns calm.
    s.removeObject(DRAGONITE_OBJECT);
    s.setFlag(HIDE_DRAGONITE);
    s.setVarFromValue(QUEST, Q.DONE);
    s.setFlag(CALM);
    s.setFlag(HIDE_CORWIN);
    s.clearFlag(HIDE_CORWIN_ROUTE_210);
    s.playSe(SE_WIND);
    s.scrCmd0c3();
    say(s, t('Text_MistLifts'));
    s.playDefaultMusic();
    s.releaseAll();
    s.end();
  }),

  // An optional battle: a Galactic Grunt scouting the legend.
  label('fogbound-valley:FogboundValley_Grunt', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    s.playTrainerEncounterBgm(GRUNT_TRAINER);
    s.message(t('Text_GruntIntro'));
    s.showYesNoMenu(RESULT);
    s.if(ne(RESULT, YES), (s) => {
      say(s, t('Text_GruntNo'));
      s.playDefaultMusic();
      s.releaseAll();
      s.end();
    });
    s.closeMessage();
    s.startTrainerBattle(GRUNT_TRAINER, 0);
    s.checkWonBattle(RESULT);
    s.if(eq(RESULT, 0), (s) => blackOut(s));
    say(s, t('Text_GruntAfter'));
    s.fadeScreen(6, 1, 0, 0);
    s.waitFadeScreen();
    s.removeObject(GRUNT);
    s.setFlag(HIDE_GRUNT);
    s.fadeScreen(6, 1, 1, 0);
    s.waitFadeScreen();
    s.releaseAll();
    s.end();
  }),

  // The way back: the valley's south mouth (a coord event) leads out beside the elder, facing east.
  label('fogbound-valley:FogboundValley_Exit', (s) => {
    s.lockAll();
    s.warp(map('platinum:MAP_HEADER_ROUTE_210_NORTH'), 0, 548, 525, 3);
    s.releaseAll();
    s.end();
  }),
];

function blackOut(s: Script): void {
  s.blackOutFromBattle();
  s.releaseAll();
  s.end();
}
