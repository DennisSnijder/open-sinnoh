// The edge of what is open of Johto (docs/research/johto-expansion.md decision 9): coordinate events at the way out of
// each zone that leads further (patches.json), and a note on Mr. Pokémon's door. Each milestone moves them.
import { label } from '@opensinnoh/script';
import { mv, PLAYER, say, SE_SELECT, t } from './lib/common.ts';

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

export default [
  // Route 30's north end, to Route 31.
  turnBack('Edge_Route30North', 'MV_StepSouth'),
  // The Route 29 gatehouse's north door, to Route 46.
  turnBack('Edge_Route46Gate', 'MV_StepSouth'),
  label('johto:Edge_MrPokemonDoor', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    say(s, t('Text_MrPokemonAway'));
    s.releaseAll();
    s.end();
  }),
];
