// Canalave City: a sailor beside Eldritch on the dock (patched into the zone's objects) appears once the player has
// entered the Hall of Fame, and sails to Johto. Her ship leaves as the Iron Island boat does (Platinum's boat scene),
// and the trip ends on New Bark Town's shore. The first time, HeartGold's new game is set as finished up to the
// player's walk to Route 29 (arrive.ts), so Johto's scripts never start the scenes of a new trainer from New Bark.
import { eq, label, ne, not, type Script } from '@opensinnoh/script';
import { BOAT, DIR, f, greet, JOHTO, line, NEW_BARK, NEW_BARK_SHORE, pf, RESULT, say, t, YES } from './lib/common.ts';
import { ARRIVE } from './arrive.ts';

const HIDE_SAILOR = f('FLAG_HIDE_CANALAVE_SAILOR');
/** Set on the first landing in New Bark: its lines are said once. */
const LANDED = f('FLAG_LANDED');

/** The boat to New Bark, facing west into the town. */
export const sailToJohto = (s: Script) => s.playBoatCutscene(BOAT.FROM_CANALAVE, DIR.LEFT, NEW_BARK, NEW_BARK_SHORE.x, NEW_BARK_SHORE.z);

export default [
  // Canalave's own transition script, after the sailor is shown or hidden: she is there once the game is completed.
  label('johto:Canalave_OnTransition', (s) => {
    s.if(
      pf('FLAG_GAME_COMPLETED'),
      (s) => s.clearFlag(HIDE_SAILOR),
      (s) => s.setFlag(HIDE_SAILOR),
    );
    s.goTo(label('platinum:CanalaveCity_OnTransition'));
  }),

  label('johto:Canalave_Sailor', (s) => {
    greet(s);
    s.if(eq(JOHTO, 0), (s) => {
      line(s, t('Text_SailorFirst'));
      line(s, t('Text_SailorElm'));
    });
    s.message(t('Text_SailorAsk'));
    s.showYesNoMenu(RESULT);
    s.if(ne(RESULT, YES), (s) => {
      say(s, t('Text_SailorLater'));
      s.releaseAll();
      s.end();
    });
    say(s, t('Text_SailorAboard'));
    // The first trip sets Johto's story where a Sinnoh trainer joins it (arrive.ts).
    s.if(eq(JOHTO, 0), (s) => s.call(ARRIVE));
    sailToJohto(s);
    s.if(not(LANDED), (s) => {
      s.setFlag(LANDED);
      line(s, t('Text_ArriveFirst'));
      say(s, t('Text_ArriveLook'));
    });
    s.releaseAll();
    s.end();
  }),
];
