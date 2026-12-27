// The Quiet Hollow: the way back to the town, and a Burrowbit with moves and a held item of its own.
import { encounter, eq, flag, label, map, text, variable } from '@opensinnoh/script';

const RESULT = variable('fixture:VAR_RESULT');
/** The Burrowbit's `localId` in the zone's objects. */
const BURROWBIT = 1;
/** What get_battle_result writes when the player ran. */
const FLED = 5;

export default [
  // The hollow's south edge (a `coords` event) leads to the town, below the keeper.
  label('demo-mod:Hollow_Exit', (s) => {
    s.lockAll();
    s.warp(map('fixture:TOWN'), 0, 20, 25, 1);
    s.releaseAll();
    s.end();
  }),

  // Caught or beaten it is gone for good (its `hideFlag`); run from, it stays.
  label('demo-mod:Hollow_Burrowbit', (s) => {
    s.lockAll();
    s.facePlayer();
    s.message(text('demo-mod:Text_BurrowbitCry'));
    s.waitButton();
    s.closeMessage();
    s.opensinnohStaticBattle(encounter('demo-mod:STATIC_BURROWBIT'));
    s.checkWonBattle(RESULT);
    s.if(eq(RESULT, 0), (s) => {
      s.blackOutFromBattle(); // lost: back to where the player last healed
      s.releaseAll();
      s.end();
    });
    s.getBattleResult(RESULT);
    s.if(eq(RESULT, FLED), (s) => {
      s.releaseAll();
      s.end();
    });
    s.setFlag(flag('demo-mod:FLAG_HIDE_HOLLOW_BURROWBIT'));
    s.removeObject(BURROWBIT);
    s.releaseAll();
    s.end();
  }),
];
