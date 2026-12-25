// Route 42 to Mahogany, the Lake of Rage and the Rocket hideout (docs/research/johto-expansion.md, J8): all of it runs
// as HeartGold has it. This replaces a second Strength, and holds back the Radio Tower's story (Elm's call to it).
import { eq, item, label, movement, variable, type Script } from '@opensinnoh/script';
import { hf, hv, PLAYER, RESULT, say, t } from './lib/common.ts';

const HM04 = item('platinum:ITEM_HM04');
const HIKER = 10;
const SE_BUMP = 1537;
/** VAR_0x8000 and VAR_0x8001: get_player_map_pos, as HeartGold's scene has it. */
const PLAYER_X = variable('hgss:var/32768');
const PLAYER_Z = variable('hgss:var/32769');
/** The hiker's way out of the cave to the player and back, by the player's row (scr_seq_R42_000). */
const ROWS = [
  { z: 172, out: 'mv_198', back: 'mv_1dc' },
  { z: 173, out: 'mv_1a4', back: 'mv_1f0' },
  { z: 174, out: 'mv_1b0', back: 'mv_204' },
  { z: 175, out: 'mv_1bc', back: 'mv_210' },
  { z: 176, out: 'mv_1c8', back: 'mv_224' },
] as const;
const R42 = (name: string) => movement(`hgss:scr_seq_R42/${name}`);

const byRow = (s: Script, way: 'out' | 'back') => {
  for (const row of ROWS) s.if(eq(PLAYER_Z, row.z), (s) => s.applyMovement(HIKER, R42(row[way])));
  s.waitMovement();
};

export default [
  // The hiker who runs out of Mt. Mortar with Strength, for a trainer who has it.
  label('johto:Route42_Hiker', (s) => {
    s.checkItem(HM04, 1, RESULT);
    s.if(eq(RESULT, 0), (s) => s.goTo(label('hgss:scr_seq_R42_000')));
    s.lockAll();
    s.applyMovement(PLAYER, R42('mv_17c'));
    s.waitMovement();
    s.getPlayerMapPos(PLAYER_X, PLAYER_Z);
    s.clearFlag(hf('FLAG_HIDE_ROUTE_42_HIKER'));
    s.addObject(HIKER);
    byRow(s, 'out');
    s.playSe(SE_BUMP);
    s.applyMovement(PLAYER, R42('mv_184'));
    s.waitMovement();
    say(s, t('Text_HikerStrength'));
    s.applyMovement(HIKER, R42('mv_1d4'));
    s.waitMovement();
    byRow(s, 'back');
    s.setFlag(hf('FLAG_HIDE_ROUTE_42_HIKER'));
    s.removeObject(HIKER);
    s.setVarFromValue(hv('VAR_UNK_4091'), 1);
    s.releaseAll();
    s.end();
  }),
  // Fly's giver in Cianwood with four of the middle Badges: no call from Elm about the Radio Tower yet. Olivine's and
  // Mahogany's (their frame scripts) are taken out by patches.json; VAR_MIDGAME_BADGES stays 4 for its milestone.
  label('hgss:scr_seq_T24/off_f0', (s) => {
    s.releaseAll();
    s.end();
  }),
];
