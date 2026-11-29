// The Fogbound Valley's glade (one ROM chunk, Fullmoon Island's glade, in fog): Corwin waits here once found; three
// shrine stones (Dusk in the west, Noon in the north, Dawn in the east) read in the tale's order, the day run
// backward, each only with its verse copied from the Echo Hollow; a Galactic Grunt to battle or leave be. The Stone
// of Dawn wakes the dragon: a roar, the ground shakes, and a great shape sweeps over the pond and away, toward
// Mistmere, where it waits (scripts/mere.ts); the Fogwood's northeast path leads there from then on. Once it is caught or defeated the mist
// lifts for good (every zone's onTransition keeps the weather clear on later visits).
//
// Seams for later features: the stones are objects 3–5 (their labels `fogbound-valley:FogboundValley_Stone*`), and
// the next one to read follows VAR_FOGBOUND_QUEST (2 Dusk, 3 Noon, 4 Dawn): what the Mist Compass points at here.
import { eq, ge, label, ne, not, trainer, type Flag, type Script, type Text } from '@opensinnoh/script';
import { blackOut, blink, clearOnceCalm, DIR, DRAGONITE, f, line, move, mv, PLAYER, Q, QUEST, RESULT, ROUTE_210, RUMBLE, say, SE_SELECT, SE_SPARKLE, SEQ_EV_LEGEND, t, VERSE, YES, zone } from './lib/common.ts';

const CORWIN = 1;
const GRUNT = 2;
/**
 * The dragon's flight over the glade (a species sprite: the HGSS add-on's Dragonite), shown only while it flies: high
 * in the air from the west, swooping low over the pond and climbing away north (MV_FlyBy's altitudes).
 */
const FLYBY = 7;
const HIDE_FLYBY = f('FLAG_HIDE_FLYBY');
const HIDE_GRUNT = f('FLAG_HIDE_GRUNT');
const GRUNT_TRAINER = trainer('fogbound-valley:TRAINER_GALACTIC_GRUNT_FOGBOUND_VALLEY');

/**
 * A shrine stone: its title, then its verse. Read once (the verse glows) when the tale reaches it (`at`: the quest
 * state that reads it) and its verse was copied in the Hollow; worn smooth without the verse; blurred out of order.
 * The Stone of Dawn wakes the dragon (`then`).
 */
const stone = (name: string, verse: Text, copied: Flag, at: number, then?: (s: Script) => void) =>
  label(`fogbound-valley:FogboundValley_Stone${name}`, (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    line(s, t(`Text_Stone${name}Title`));
    s.if(ge(QUEST, at + 1), (s) => {
      line(s, verse);
      say(s, t('Text_StoneStillGlows'));
      s.releaseAll();
      s.end();
    });
    s.if(not(copied), (s) => {
      say(s, t('Text_StoneWorn'));
      s.releaseAll();
      s.end();
    });
    s.if(eq(QUEST, at), (s) => {
      s.bufferPlayerName(0);
      line(s, t('Text_StoneRecite'));
      line(s, verse);
      s.playSe(SE_SPARKLE);
      say(s, t('Text_StoneGlows'));
      s.setVarFromValue(QUEST, at + 1);
      if (then) return then(s);
      s.releaseAll();
      s.end();
    });
    say(s, t('Text_StoneFaded'));
    s.releaseAll();
    s.end();
  });

export default [
  clearOnceCalm('fogbound-valley:FogboundValley_OnTransition'),

  label('fogbound-valley:FogboundValley_Corwin', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    s.if(eq(QUEST, Q.AWAKE), (s) => {
      say(s, t('Text_CorwinWaiting'));
      s.releaseAll();
      s.end();
    });
    for (const copied of [VERSE.DUSK, VERSE.NOON, VERSE.DAWN])
      s.if(not(copied), (s) => {
        say(s, t('Text_CorwinVerses'));
        s.releaseAll();
        s.end();
      });
    say(s, t('Text_CorwinHint'));
    s.releaseAll();
    s.end();
  }),

  stone('Dusk', t('Text_StoneDusk'), VERSE.DUSK, Q.FOUND),
  stone('Noon', t('Text_StoneNoon'), VERSE.NOON, Q.DUSK),
  // The dragon wakes: a distant roar and the ground shaking (the following Pokémon, if one is out, starts and looks
  // up), Corwin's call (and the Grunt's exit, if he is still here), and the Dragonite sweeping over the glade, away north.
  stone('Dawn', t('Text_StoneDawn'), VERSE.DAWN, Q.NOON, (s) => {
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
      blink(s, (s) => {
        s.removeObject(GRUNT);
        s.setFlag(HIDE_GRUNT);
      });
    });
    s.clearFlag(HIDE_FLYBY);
    s.addObject(FLYBY);
    s.playCry(DRAGONITE, 0);
    move(s, FLYBY, 'MV_FlyBy');
    s.removeObject(FLYBY);
    s.setFlag(HIDE_FLYBY);
    say(s, t('Text_FlyBy'));
    move(s, CORWIN, 'MV_Exclaim');
    say(s, t('Text_CorwinLake'));
    s.playDefaultMusic();
    s.releaseAll();
    s.end();
  }),

  label('fogbound-valley:FogboundValley_Pond', (s) => {
    s.lockAll();
    s.if(ge(QUEST, Q.DONE), (s) => say(s, t('Text_PondCalm')), (s) => say(s, t('Text_PondStill')));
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
    blink(s, (s) => {
      s.removeObject(GRUNT);
      s.setFlag(HIDE_GRUNT);
    });
    s.releaseAll();
    s.end();
  }),

  // The south path: back into the Fogwood (its north path); once the mist has lifted, straight out beside the elder.
  label('fogbound-valley:FogboundValley_Exit', (s) => {
    s.lockAll();
    s.if(
      ge(QUEST, Q.DONE),
      (s) => s.warp(ROUTE_210, 0, 548, 525, DIR.RIGHT),
      (s) => s.warp(zone('FOGWOOD'), 0, 43, 33, DIR.DOWN),
    );
    s.releaseAll();
    s.end();
  }),
];
