// Olivine and Cianwood (docs/research/johto-expansion.md, J7): the farm, the Lighthouse, both Gyms and the pharmacy run
// as HeartGold has them. These replace gifts a trainer may have from Sinnoh already, phone numbers and photos.
import { eq, item, label, movement, not, variable, type Cond, type ItemRef, type Script } from '@opensinnoh/script';
import { greet, hf, hv, PLAYER, RESULT, SE_SELECT, say, t } from './lib/common.ts';

const HM02 = item('platinum:ITEM_HM02');
const SEAL_CASE = item('platinum:ITEM_SEAL_CASE');
const GOOD_ROD = item('platinum:ITEM_GOOD_ROD');
const TWIN = 0;
const CHUCKS_WIFE = 0;
const BAOBA = 8;
/** The player's z, which Baoba's scene has read into VAR_TEMP_x4001. */
const BAOBA_ROW = variable('hgss:var/16385');
/** VAR_UNK_4116, Fly's gift: given. */
const FLY_GIVEN = 2;

/** HeartGold's own scene, unless the Bag has the gift already; so is every case of `others` (the gift not due, or given). */
const unlessOwned = (s: Script, what: ItemRef, theirs: string, ...others: Cond[]) => {
  const own = label(`hgss:${theirs}`);
  for (const other of others) s.if(other, (s) => s.goTo(own));
  s.checkItem(what, 1, RESULT);
  s.if(eq(RESULT, 0), (s) => s.goTo(own));
};

export default [
  // Moomoo Farm's twin, once Miltank is well: the Seal Case.
  label('johto:Moomoo_Twin', (s) => {
    unlessOwned(s, SEAL_CASE, 'scr_seq_R39R0201_000', not(hf('FLAG_UNK_0AA')), hf('FLAG_UNK_100'));
    greet(s);
    say(s, t('Text_TwinSealCase'));
    s.setFlag(hf('FLAG_UNK_100'));
    s.applyMovement(TWIN, movement('hgss:scr_seq_R39R0201/mv_21c'));
    s.waitMovement();
    s.releaseAll();
    s.end();
  }),
  // Olivine's angler.
  label('johto:Olivine_Angler', (s) => {
    unlessOwned(s, GOOD_ROD, 'scr_seq_T26R0601_000', hf('FLAG_GOT_GOOD_ROD'));
    greet(s);
    say(s, t('Text_AnglerGoodRod'));
    s.setFlag(hf('FLAG_GOT_GOOD_ROD'));
    s.releaseAll();
    s.end();
  }),
  // Chuck's wife at the Gym's door with the Storm Badge won: Fly.
  label('johto:Cianwood_FlyGift', (s) => {
    unlessOwned(s, HM02, 'scr_seq_T24_006');
    s.lockAll();
    s.applyMovement(CHUCKS_WIFE, movement('hgss:scr_seq_T24/mv_c4'));
    s.applyMovement(PLAYER, movement('hgss:scr_seq_T24/mv_e4'));
    s.waitMovement();
    say(s, t('Text_ChucksWifeFly'));
    s.setFlag(hf('FLAG_GOT_HM02'));
    s.setVarFromValue(hv('VAR_UNK_4116'), FLY_GIVEN);
    s.applyMovement(CHUCKS_WIFE, movement('hgss:scr_seq_T24/mv_d8'));
    s.waitMovement();
    s.if(eq(hv('VAR_MIDGAME_BADGES'), 4), (s) => s.goTo(label('johto:Call_ElmRadioTower')));
    s.releaseAll();
    s.end();
  }),
  // Baoba on Route 39, in HeartGold's own scene: he tells of his Safari Zone and goes, without a phone number.
  label('hgss:scr_seq_R39/off_156', (s) => s.goTo(label('johto:Route39_Baoba'))),
  label('johto:Route39_Baoba', (s) => {
    s.waitMovement();
    say(s, t('Text_Baoba'));
    s.if(
      eq(BAOBA_ROW, 171),
      (s) => {
        s.applyMovement(BAOBA, movement('hgss:scr_seq_R39/mv_234'));
        s.goTo(label('hgss:scr_seq_R39/off_1cf'));
      },
      (s) => s.goTo(label('hgss:scr_seq_R39/off_1ac')),
    );
  }),
  // The camera by Cameron's house.
  label('johto:Cianwood_Camera', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    say(s, t('Text_CianwoodCamera'));
    s.releaseAll();
    s.end();
  }),
];
