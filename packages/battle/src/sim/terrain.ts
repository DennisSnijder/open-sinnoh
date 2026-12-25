/** Moves that depend on where the battle is (decomp sTerrainToMove, sTerrainToSecondaryEffect, sTerrainToType). */
import type { ActiveMove, Battle, Pokemon } from '@pkmn/sim';
import { setting } from './setting.ts';

type Secondary = NonNullable<ActiveMove['secondary']>;
/** What Nature Power becomes, what Secret Power's side effect is, the type Camouflage gives. */
type Place = [move: string, effect: Partial<Secondary>, type: string];

const FIELD: Place = ['earthquake', { boosts: { accuracy: -1 } }, 'Ground'];
const GRASS: Place = ['seedbomb', { status: 'slp' as never }, 'Grass'];
const ROCKS: Place = ['rockslide', { volatileStatus: 'flinch' }, 'Rock'];
/** A building, and every terrain after the bridge (the League's rooms, the Frontier's, the Distortion World). */
const BUILDING: Place = ['triattack', { status: 'par' as never }, 'Normal'];
const PLACES: Record<string, Place> = {
  PLAIN: FIELD,
  SAND: FIELD,
  GRASS,
  PUDDLE: GRASS,
  MOUNTAIN: ROCKS,
  CAVE: ROCKS,
  SNOW: ['blizzard', { status: 'frz' as never }, 'Ice'],
  WATER: ['hydropump', { boosts: { atk: -1 } }, 'Water'],
  ICE: ['icebeam', { status: 'frz' as never }, 'Ice'],
  GREAT_MARSH: ['mudbomb', { boosts: { spe: -1 } }, 'Ground'],
  BRIDGE: ['airslash', { boosts: { evasion: -1 } }, 'Flying'],
};
const place = (battle: Battle): Place => PLACES[setting(battle).terrain ?? ''] ?? BUILDING;

export const terrainMoves = {
  naturepower: {
    inherit: true,
    onHit(this: Battle, pokemon: Pokemon) {
      this.actions.useMove(place(this)[0], pokemon);
    },
  },
  secretpower: {
    inherit: true,
    onModifyMove(this: Battle, move: ActiveMove) {
      move.secondaries = [{ chance: 30, ...place(this)[1] }];
    },
  },
  camouflage: {
    inherit: true,
    onHit(this: Battle, target: Pokemon) {
      const type = place(this)[2];
      if (target.hasType(type) || !target.setType(type)) return false;
      this.add('-start', target, 'typechange', type);
    },
  },
};
