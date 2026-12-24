// The edge of what is open of Johto (docs/research/johto-expansion.md decision 9): coordinate events at the way out of
// each zone that leads further (patches.json). Each milestone moves them.
import { label, lt } from '@opensinnoh/script';
import { J, JOHTO, mv, PLAYER, say, t } from './lib/common.ts';

/** The player turns back the way they came. */
const turnBack = (name: string, back: string, why = 'Text_RoadClosed') =>
  label(`johto:${name}`, (s) => {
    s.lockAll();
    say(s, t(why));
    s.applyMovement(PLAYER, mv(back));
    s.waitMovement();
    s.releaseAll();
    s.end();
  });

export default [
  // The Route 29 gatehouse's north door, to Route 46.
  turnBack('Edge_Route46Gate', 'MV_StepSouth'),
  // Violet City's gatehouse to Route 36; Dark Cave's ways to Route 45 (by Surf) and Route 46 (past Strength's boulder).
  turnBack('Edge_Route36Gate', 'MV_StepEast'),
  turnBack('Edge_DarkCaveNorth', 'MV_StepSouth'),
  turnBack('Edge_DarkCaveSouth', 'MV_StepNorth'),
  // The Ruins of Alph: the gatehouse to Route 36; the chambers and the hall with their puzzles (one of them by Union
  // Cave's back door);
  // the Research Center (HeartGold's own event on its doorstep, the Arceus one, waits with them).
  turnBack('Edge_AlphRoads', 'MV_StepSouth'),
  turnBack('Edge_AlphChambers', 'MV_StepSouth', 'Text_AlphChambersClosed'),
  turnBack('Edge_AlphResearch', 'MV_StepSouth', 'Text_AlphResearchClosed'),
  // Route 35: the gate to the National Park and the Pokéathlon Dome; past the tree Cut opens, the way to Route 36.
  turnBack('Edge_ParkGate', 'MV_StepSouth', 'Text_ParkGateClosed'),
  turnBack('Edge_Route36South', 'MV_StepSouth'),
  // Goldenrod's Global Terminal.
  turnBack('Edge_GlobalTerminal', 'MV_StepSouth', 'Text_GlobalTerminalClosed'),
  // Route 30's north end, shut until the errand is done (HeartGold shuts it with a battle): the thief is met and
  // named before Violet City. A trainer without a partner is sent to Elm.
  label('johto:Edge_Route30North', (s) => {
    s.lockAll();
    s.if(
      lt(JOHTO, J.ERRAND),
      (s) => say(s, t('Text_Route30ElmFirst')),
      (s) => say(s, t('Text_Route30ErrandFirst')),
    );
    s.applyMovement(PLAYER, mv('MV_StepSouth'));
    s.waitMovement();
    s.releaseAll();
    s.end();
  }),
  // Mr. Pokémon's doorstep, for a trainer who has not been to Elm yet.
  label('johto:Edge_MrPokemonDoor', (s) => {
    s.lockAll();
    say(s, t('Text_MrPokemonAway'));
    s.applyMovement(PLAYER, mv('MV_StepSouth'));
    s.waitMovement();
    s.releaseAll();
    s.end();
  }),
];
