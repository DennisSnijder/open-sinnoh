// The Fogwood (one ROM forest chunk, repeated 3×3 so its paths seem to run on into more of the same trees): a clearing
// whose five paths all look alike. Four lead on (northwest, north, northeast, west), the fifth back to the Echo Hollow.
// While Corwin is lost (quest 1) only the true path's turns go deeper (VAR_WOODS_STEP counts them); a wrong turn and
// the mist leads you back to where you came in. The Mist Compass points down the true path. After the fourth turn,
// Corwin is found in the clearing. From then on the north path leads straight to the glade, and once the dragon
// has woken (quest 5) the northeast path to Mistmere.
//
// Seams for the Compass (poketch/compass.ts): the exits are the coords below, the start is (33, 54), and the true
// path is TRUE_PATH by VAR_WOODS_STEP.
import { eq, ge, item, label, not, type Script } from '@opensinnoh/script';
import { clearOnceCalm, DIR, f, find, move, Q, QUEST, say, SE_SELECT, t, talk, WOODS, zone } from './lib/common.ts';

const CORWIN = 1;
const HIDE_CORWIN = f('FLAG_HIDE_CORWIN_WOODS');
const HIDE_HIKER = f('FLAG_HIDE_HIKER_WOODS');
const HIDE_SCALE = f('FLAG_HIDE_WOODS_SCALE');
const GOT_SCALE = f('FLAG_ITEM_DRAGON_SCALE');

type Exit = 'Northwest' | 'North' | 'Northeast' | 'West' | 'Back';
/** The true path, one exit per turn (VAR_WOODS_STEP 0–3). */
const TRUE_PATH: Exit[] = ['North', 'West', 'Northeast', 'Northwest'];

/** Back to the clearing's start, the southwest path behind you. */
const toStart = (s: Script) => s.warp(zone('FOGWOOD'), 0, 33, 54, DIR.RIGHT);
const toHollow = (s: Script) => s.warp(zone('ECHO_HOLLOW'), 0, 11, 2, DIR.DOWN);
const lost = (s: Script) => {
  say(s, t('Text_WoodsLost'));
  s.setVarFromValue(WOODS, 0);
  toStart(s);
};

const exit = (name: Exit) =>
  label(`fogbound-valley:Fogwood_Exit${name}`, (s) => {
    s.lockAll();
    // Corwin found: the north path to the glade, the way back to the Hollow; once the dragon has woken, the northeast
    // path to Mistmere. The others still lead around.
    s.if(ge(QUEST, Q.FOUND), (s) => {
      if (name === 'North') s.warp(zone('FOGBOUND_VALLEY'), 0, 16, 20, DIR.UP);
      else if (name === 'Back') toHollow(s);
      else if (name === 'Northeast') s.if(ge(QUEST, Q.AWAKE), (s) => s.warp(zone('MISTMERE'), 0, 22, 11, DIR.RIGHT), lost);
      else lost(s);
      s.releaseAll();
      s.end();
    });
    if (name === 'Back') {
      s.setVarFromValue(WOODS, 0);
      toHollow(s);
    } else {
      s.if(
        eq(WOODS, TRUE_PATH.indexOf(name)),
        (s) => {
          s.addVar(WOODS, 1);
          // The last turn: Corwin waits in the clearing it leads to.
          if (TRUE_PATH.indexOf(name) === TRUE_PATH.length - 1) s.clearFlag(HIDE_CORWIN);
          toStart(s);
        },
        (s) => lost(s),
      );
    }
    s.releaseAll();
    s.end();
  });

export default [
  // The weather; the lost hiker only in the first clearing while Corwin is lost; the Dragon Scale only in the third.
  clearOnceCalm('fogbound-valley:Fogwood_OnTransition', (s) => {
    s.setFlag(HIDE_HIKER);
    s.if(eq(QUEST, Q.SENT), (s) => s.if(eq(WOODS, 0), (s) => s.clearFlag(HIDE_HIKER)));
    s.setFlag(HIDE_SCALE);
    s.if(not(GOT_SCALE), (s) => s.if(eq(WOODS, 2), (s) => s.clearFlag(HIDE_SCALE)));
  }),

  exit('Northwest'),
  exit('North'),
  exit('Northeast'),
  exit('West'),
  exit('Back'),

  // The fourth clearing (onFrame while VAR_WOODS_STEP is 4): Corwin, lost since dawn, finds the player.
  label('fogbound-valley:Fogwood_CorwinFound', (s) => {
    s.lockAll();
    move(s, CORWIN, 'MV_CorwinApproachWoods');
    say(s, t('Text_CorwinFound'));
    move(s, CORWIN, 'MV_CorwinLeaveWoods');
    s.removeObject(CORWIN);
    s.setFlag(HIDE_CORWIN);
    s.setVarFromValue(QUEST, Q.FOUND);
    s.setVarFromValue(WOODS, 0);
    // The hiker finds his own way out after you, onto the Mistward Path.
    s.setFlag(HIDE_HIKER);
    s.clearFlag(f('FLAG_HIDE_HIKER_PATH'));
    s.releaseAll();
    s.end();
  }),

  label('fogbound-valley:Fogwood_Corwin', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    say(s, t('Text_CorwinHint'));
    s.releaseAll();
    s.end();
  }),

  talk('fogbound-valley:Fogwood_Hiker', t('Text_HikerLost')),
  find('fogbound-valley:Fogwood_DragonScale', item('platinum:ITEM_DRAGON_SCALE'), 1, GOT_SCALE, 3),
];
