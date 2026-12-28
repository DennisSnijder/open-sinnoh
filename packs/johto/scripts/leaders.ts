// After HeartGold's League the Gym Leaders leave their halls on some days to trade phone numbers for rematches, the S.S.
// Aqua takes passengers to Kanto and the Battle Frontier opens. There is no phone here, no Kanto and no second Frontier
// (docs/research/johto-expansion.md, J11), so each script that asks `FLAG_GAME_CLEAR` for one of them goes on as before it.
import { label, text, type Script } from '@opensinnoh/script';
import { greet, hf } from './lib/common.ts';

const at = (name: string) => label(`hgss:scr_seq_${name}`);
/** A branch taken once the League is won, sent on to the one taken before it. */
const as = (branch: string, before: string) => label(`hgss:scr_seq_${branch}`, (s) => s.goTo(at(before)));
/** The end of a map's arrival script: someone is here, or is not. */
const arrival = (branch: string, hide: string, here: boolean) =>
  label(`hgss:scr_seq_${branch}`, (s) => {
    if (here) s.clearFlag(hf(hide));
    else s.setFlag(hf(hide));
    s.end();
  });
const lastLine = (s: Script, bank: string) => {
  s.message(text(`hgss:msg_${bank}`));
  s.waitButton();
  s.closeMessage();
  s.releaseAll();
  s.end();
};

export default [
  // The leaders in their Gyms.
  arrival('T23GYM0102/off_6c', 'FLAG_HIDE_AZALEA_GYM_BUGSY', true),
  as('T25GYM0101_004', 'T25GYM0101/off_100'),
  arrival('T27GYM0101/off_83', 'FLAG_HIDE_ECRUTEAK_GYM_MORTY', true),
  as('T26GYM0101_007', 'T26GYM0101/off_15a'),
  as('T28GYM0101/off_1b', 'T28GYM0101/off_b2'),
  // Pryce's photo.
  label('hgss:scr_seq_T28GYM0101/off_198', (s) => lastLine(s, '0622_T28GYM0101_00005')),
  arrival('T30GYM0101/off_44', 'FLAG_HIDE_BLACKTHORN_GYM_CLAIR', true),
  // And not where they go to be asked: the National Park, Bellchime Trail, the department store, Olivine's café, the
  // Lake of Rage, Route 47 and the Dragon's Den. The rival still trains in the Den.
  as('D17R1101/off_1b', 'D17R1101/off_a5'),
  as('T25R1006/off_33', 'T25R1006/off_11d'),
  as('T26R0701/off_4e', 'T26R0701/off_c3'),
  as('T29/off_139', 'T29/off_1a7'),
  as('R47/off_b2', 'R47/off_e6'),
  arrival('D44R0102/off_7d', 'FLAG_HIDE_VICTORY_ROAD_CLAIR', false),
  // Chuck's wife, who has his number.
  as('T24/off_276', 'T24/off_26b'),
  // The S.S. Aqua stays in port, and the first in line for the Battle Frontier stays in line.
  label('hgss:scr_seq_P01R0101_000', (s) => {
    greet(s);
    s.goTo(at('P01R0101/off_361'));
  }),
  label('hgss:scr_seq_W40R0101_001', (s) => s.end()),
  label('hgss:scr_seq_W40R0101/off_b1', (s) => {
    s.message(text('hgss:msg_0745_W40R0101_00000'));
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),
  label('hgss:scr_seq_W40R0101/off_108', (s) => lastLine(s, '0745_W40R0101_00003')),
];
