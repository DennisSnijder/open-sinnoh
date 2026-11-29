// The route NPC, and stand-ins for the decomp's FIELD_MOVES scripts (the world starts them).
import { label } from '@opensinnoh/script';
import { f, t, talk } from './lib/common.ts';

export default [
  talk('Route_Npc', t('Text_RouteNpc'), { face: true }),
  ...['Surf', 'Waterfall', 'RockClimb'].map((move) => label(`fixture:FieldMoves_${move}`, (s) => s.end())),
  label('fixture:FieldMoves_Boulder', (s) => {
    s.setFlag(f('FLAG_STRENGTH_ACTIVE'));
    s.end();
  }),
];
