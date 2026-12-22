// The edge of what is open of Johto (docs/research/johto-expansion.md decision 9): coordinate events at the way out of
// each zone that leads further (patches.json), and notes on closed doors. Each milestone moves them.
import { label, lt } from '@opensinnoh/script';
import { J, JOHTO, mv, PLAYER, say, SE_SELECT, t } from './lib/common.ts';

/** The player turns back the way they came. */
const turnBack = (name: string, back: string) =>
  label(`johto:${name}`, (s) => {
    s.lockAll();
    say(s, t('Text_RoadClosed'));
    s.applyMovement(PLAYER, mv(back));
    s.waitMovement();
    s.releaseAll();
    s.end();
  });

/** A door that is shut for now: a note read from the step below it. */
const note = (name: string) =>
  label(`johto:${name}`, (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    say(s, t(`Text_${name}`));
    s.releaseAll();
    s.end();
  });

export default [
  // The Route 29 gatehouse's north door, to Route 46.
  turnBack('Edge_Route46Gate', 'MV_StepSouth'),
  // Violet City: the walk south to Route 32 and the gatehouse to Route 36; Dark Cave's way (by Surf) to Route 45.
  turnBack('Edge_VioletSouth', 'MV_StepNorth'),
  turnBack('Edge_Route36Gate', 'MV_StepEast'),
  turnBack('Edge_DarkCaveNorth', 'MV_StepSouth'),
  note('VioletGymDoor'),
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
