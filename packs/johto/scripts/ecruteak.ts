// Route 36 to Ecruteak (docs/research/johto-expansion.md, J6): the strange tree, the Burned Tower, the Gym and Bell
// Tower's gate run as HeartGold has them. These replace what needs the Berry Pots, a second Surf, a phone
// or a Dowsing Machine.
import { eq, item, label, movement, text, variable, type Script } from '@opensinnoh/script';
import { greet, hf, hv, RESULT, say, t } from './lib/common.ts';

/** VAR_0x8004 and VAR_0x8005: the item and count HeartGold's giving script (0003_008) reads. */
const GIVEN_ITEM = variable('hgss:var/32772');
const GIVEN_COUNT = variable('hgss:var/32773');
const ORAN_BERRY = 155;
const PECHA_BERRY = 151;
const HM03 = item('platinum:ITEM_HM03');
/** On Route 36 and in the Dance Theater. */
const FLORIA = 5;
const GENTLEMAN = 2;
/** get_player_dir: down. */
const FACING_SOUTH = 1;
/** VAR_UNK_410C, the Dance Theater's story: the gentleman has thanked the player. */
const THEATER_THANKED = 3;

const give = (s: Script, what: number, count: number) => {
  s.setVarFromValue(GIVEN_ITEM, what);
  s.setVarFromValue(GIVEN_COUNT, count);
  s.callCommonScript(label('hgss:scr_seq_0003_008'));
};

/** The gentleman's thanks for the Grunt's defeat (scr_seq_T27R0501_011 and 012): a trainer who has Surf gets a line. */
const thanks = (name: string, theirs: string, there: string, back: string) =>
  label(`johto:${name}`, (s) => {
    s.checkItem(HM03, 1, RESULT);
    s.if(eq(RESULT, 0), (s) => s.goTo(label(`hgss:${theirs}`)));
    s.lockAll();
    s.applyMovement(GENTLEMAN, movement(`hgss:scr_seq_T27R0501/${there}`));
    s.waitMovement();
    say(s, t('Text_GentlemanSurf'));
    s.setFlag(hf('FLAG_GOT_HM03'));
    s.setVarFromValue(hv('VAR_UNK_410C'), THEATER_THANKED);
    s.setVarFromValue(hv('VAR_UNK_4090'), 1);
    s.applyMovement(GENTLEMAN, movement(`hgss:scr_seq_T27R0501/${back}`));
    s.waitMovement();
    s.releaseAll();
    s.end();
  });

export default [
  // Floria's thanks after the tree's battle, in HeartGold's own scene: her Berries without the Berry Pots.
  label('hgss:scr_seq_R36/off_1c6', (s) => s.goTo(label('johto:Route36_FloriaThanks'))),
  label('johto:Route36_FloriaThanks', (s) => {
    s.message(text('hgss:msg_0390_R36_00015'));
    give(s, ORAN_BERRY, 3);
    give(s, PECHA_BERRY, 3);
    say(s, t('Text_FloriaBerries'));
    s.getPlayerDir(RESULT);
    s.if(
      eq(RESULT, FACING_SOUTH),
      (s) => {
        s.applyMovement(FLORIA, movement('hgss:scr_seq_R36/mv_378'));
        s.waitMovement();
        s.goTo(label('hgss:scr_seq_R36/off_22f'));
      },
      (s) => s.goTo(label('hgss:scr_seq_R36/off_225')),
    );
  }),
  thanks('Theater_ThanksWest', 'scr_seq_T27R0501_011', 'mv_5b4', 'mv_5c4'),
  thanks('Theater_ThanksEast', 'scr_seq_T27R0501_012', 'mv_5d8', 'mv_5e8'),
  // Bill's sister, once he is home: no phone number (the Pokétch stays the device).
  label('johto:Bill_Sister', (s) => {
    greet(s);
    say(s, text('hgss:msg_0586_T25R0401_00011'));
    s.releaseAll();
    s.end();
  }),
  // The treasure hunter: the Pokétch has the Dowsing Machine, so he only points the way.
  label('johto:Ecruteak_Dowsing', (s) => {
    greet(s);
    say(s, t('Text_Dowsing'));
    s.releaseAll();
    s.end();
  }),
];
