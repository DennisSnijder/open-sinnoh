// Blackthorn City to Ho-Oh (docs/research/johto-expansion.md, J10): the Gym, the Dragon's Den, the ring's last routes,
// the Kimono Girls, the Bell Tower and its roof run as HeartGold has them. This replaces the phone call after the Badge.
import { label } from '@opensinnoh/script';
import { call, hv, t } from './lib/common.ts';

export default [
  // Out of the Dragon's Den with the Rising Badge (HeartGold's scr_seq_T30_007): Elm has the Master Ball.
  label('johto:Call_ElmMasterBall', (s) => {
    call(s, t('Text_CallElmRising'), t('Text_CallElmPresent'));
    s.setVarFromValue(hv('VAR_UNK_407B'), 2);
    s.releaseAll();
    s.end();
  }),
];
