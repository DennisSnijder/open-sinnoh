// The crossing: Halvard on Canalave City's dock (patched in beside the Iron Island boat, patches.json) and at the
// island's jetty. His boat uses Platinum's own boat scene. He is always on the island, so whoever is there can leave.
import { eq, ge, label, map } from '@opensinnoh/script';
import { ask, DIR, done, line, own, Q, QUEST, lookUp, say, SE_SELECT, shore, t, v, zone } from './lib/common.ts';

/** Decomp BOAT_TRAVEL_DIR_*: out of Canalave (the ship at the dock sails south), and into it. */
const [HOME, OUT] = [0, 3];
const DOCK = [44, 750] as const;

export default [
  label(own('Canalave_Halvard'), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    s.if(eq(v('VAR_ARRIVED'), 0), (s) => line(s, t('HalvardFirst')));
    s.if(ge(QUEST, Q.SEEN), (s) => line(s, t('HalvardLit')));
    ask(s, t('HalvardAsk'), t('HalvardLater'));
    say(s, t('HalvardAboard'));
    s.if(
      ge(QUEST, Q.SEEN),
      (s) => {
        lookUp(s);
        s.playBoatCutscene(OUT, DIR.UP, zone('ISLE_LIT'), ...shore(32, 55));
      },
      (s) => s.playBoatCutscene(OUT, DIR.UP, zone('ISLE'), ...shore(32, 55)),
    );
    done(s);
  }),

  label(own('Isle_Halvard'), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    s.if(eq(QUEST, 0), (s) => line(s, t('HalvardFog')));
    ask(s, t('HalvardHome'), t('HalvardStay'));
    say(s, t('HalvardAboard'));
    s.playBoatCutscene(HOME, DIR.LEFT, map('platinum:MAP_HEADER_CANALAVE_CITY'), ...DOCK);
    done(s);
  }),
];
