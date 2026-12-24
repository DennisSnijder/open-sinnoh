// Azalea Town (docs/research/johto-expansion.md, J4): the Slowpoke Well, the rival, the Gym and Kurt's work run as
// HeartGold has them; only Kurt's granddaughter no longer offers his phone number (the Pokétch stays the device).
import { label, movement, text, variable } from '@opensinnoh/script';
import { greet, hf, hv, say } from './lib/common.ts';

/** VAR_0x8004 and VAR_0x8005: the item and count HeartGold's giving script (0003_008) reads. */
const GIVEN_ITEM = variable('hgss:var/32772');
const GIVEN_COUNT = variable('hgss:var/32773');
/** ITEM_FAST_BALL. */
const FAST_BALL = 492;

export default [
  // Back from the Slowpoke Well (scr_seq_T23R0501_005): Kurt's thanks and first ball, then his work. Its scene var goes
  // on at once to 4, past the granddaughter's phone question.
  label('johto:Kurt_Thanks', (s) => {
    s.lockAll();
    s.setVarFromValue(hv('VAR_UNK_4080'), 4);
    s.applyMovement(0, movement('hgss:scr_seq_T23R0501/mv_2b0'));
    s.waitMovement();
    s.bufferPlayerName(0);
    s.message(text('hgss:msg_0571_T23R0501_00001'));
    s.setVarFromValue(GIVEN_ITEM, FAST_BALL);
    s.setVarFromValue(GIVEN_COUNT, 1);
    s.callCommonScript(label('hgss:scr_seq_0003_008'));
    s.setFlag(hf('FLAG_UNK_07C'));
    s.releaseAll();
    s.goTo(label('hgss:scr_seq_T23R0501/off_11a'));
  }),
  // The granddaughter once the Slowpoke are back: the line she has for someone with the number.
  label('johto:Kurt_Granddaughter', (s) => {
    s.if(hf('FLAG_BEAT_AZALEA_ROCKETS'), (s) => {
      greet(s);
      say(s, text('hgss:msg_0571_T23R0501_00013'));
      s.releaseAll();
      s.end();
    });
    s.goTo(label('hgss:scr_seq_T23R0501_002'));
  }),
];
