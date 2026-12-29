// The maps on Johto's walls (every Pokémon Center has one): HeartGold's opens its region's map, which the add-on does not
// carry, and Platinum's shows Sinnoh.
import { label } from '@opensinnoh/script';
import { RESULT, SE_SELECT, say, t } from './lib/common.ts';

export default [
  label('johto:WallMap', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.getCurrentMapId(RESULT);
    s.bufferMapName(0, RESULT);
    say(s, t('Text_WallMap'));
    s.releaseAll();
    s.end();
  }),
];
