// After the Zephyr Badge (docs/research/johto-expansion.md, J3): the Gym, Falkner, Elm's aide with the Togepi Egg and
// Route 32's scenes run as HeartGold has them; this replaces Elm's phone call, which starts the Egg's story.
import { label } from '@opensinnoh/script';
import { call, hf, hv, t } from './lib/common.ts';

export default [
  // Out of the Gym with the badge: Elm's assistant is on his way to Violet's Poké Mart with the Egg.
  label('johto:Call_ElmEgg', (s) => {
    call(s, t('Text_CallElmBadge'), t('Text_CallElmEgg'));
    s.setFlag(hf('FLAG_GOT_PICK_UP_EGG_CALL_FROM_ELM'));
    s.clearFlag(hf('FLAG_HIDE_VIOLET_SHOP_LAB_AIDE'));
    s.setFlag(hf('FLAG_HIDE_ELMS_LAB_AIDE'));
    s.setVarFromValue(hv('VAR_SCENE_VIOLET_CITY_OW'), 2);
    s.releaseAll();
    s.end();
  }),
];
