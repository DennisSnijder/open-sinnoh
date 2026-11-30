// The first trip to Johto (docs/research/johto-expansion.md decision 6): HeartGold's story as a trainer from New Bark
// leaves it on the way to Route 29 (out of bed, past Mom, with the Pokégear, Elm's errand given), so none of the scenes
// for a new trainer starts. HeartGold's own new game script runs first (the hide flags a new game starts with); the
// rest are the flags and vars that new game has set by then. Elm's partner comes after, in his lab (new-bark.ts).
import { label } from '@opensinnoh/script';
import { HG_NEW_GAME, hf, hv, J, JOHTO } from './lib/common.ts';

/** Called once, before the first boat leaves Canalave. */
export const ARRIVE = label('johto:Arrive_SetStory', (s) => {
  s.opensinnohRunLabel(HG_NEW_GAME);
  // Out of bed, the bag, the trainer card, saving and the options: the start menu's unlocks.
  for (const name of ['FLAG_GOT_BAG', 'FLAG_GOT_TRAINER_CARD', 'FLAG_GOT_SAVE_BUTTON', 'FLAG_GOT_OPTIONS_BUTTON', 'FLAG_GOT_POKEGEAR']) s.setFlag(hf(name));
  // The photographer's and the friend's Marill's first scenes are over.
  s.setFlag(hf('FLAG_HIDE_CAMERON'));
  s.setFlag(hf('FLAG_HIDE_NEW_BARK_MARILL'));
  // Route 30's battle demonstration (for a new trainer) is over: Joey stands on the road, which is open north to the
  // edge of what is open (edges.ts); HeartGold opens it once Mr. Pokémon's errand is done.
  s.setFlag(hf('FLAG_HIDE_ROUTE_30_BATTLERS'));
  s.clearFlag(hf('FLAG_HIDE_ROUTE_30_YOUNGSTER_JOEY'));
  // Mom has seen the player off, the town's and Elm's first scenes have played, Elm has called from the lab.
  s.setVarFromValue(hv('VAR_SCENE_PLAYERS_HOUSE_1F'), 2);
  s.setVarFromValue(hv('VAR_SCENE_NEW_BARK_TOWN_OW'), 2);
  s.setVarFromValue(hv('VAR_SCENE_ELMS_LAB'), 2);
  s.setVarFromValue(hv('VAR_SCENE_NEW_BARK_WEST_EXIT'), 1);
  s.setVarFromValue(JOHTO, J.ARRIVED);
  s.return();
});

export default [ARRIVE];
