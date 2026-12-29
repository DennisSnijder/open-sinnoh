// Johto's League (docs/research/johto-expansion.md, J11): HeartGold's own from Route 27 to the Hall of Fame, and an
// ending of the expansion's. After the credits the player goes on in Elm's lab (patches.json, `GameTables.league`), where
// he and the friend have heard; he passes on Lance's word, which opens the Dragon's Den's second visit (in HeartGold it
// waits for a scene on Mt. Moon). Barry has heard too, on Canalave's dock.
import { eq, label, ne, not, type Script } from '@opensinnoh/script';
import { DIR, f, greet, hf, hv, line, mv, PLAYER, RESULT, say, t, v } from './lib/common.ts';

/** 0 before the League; 1 won, Elm's words due; 2 said; 3 home by the boat, Barry's words due; 4 said. */
const LEAGUE = v('VAR_LEAGUE');
export const L = { WON: 1, TOLD: 2, DOCK: 3, HOME: 4 } as const;

/** Elm's lab: Elm and the friend by their numbers in the zone, and where the two wait with the news. */
const ELM = 0;
const FRIEND = 3;
const HIDE_FRIEND = hf('FLAG_HIDE_ELMS_LAB_FRIEND');
/** SEQ_SE_DP_KAIDAN2: someone leaving. */
const SE_LEAVE = 1538;
/** Togepi, Togetic and Togekiss: the one Elm's Egg became. */
const EGGS_OWN = [175, 176, 468];

/** Canalave's dock: Barry runs in from the Gym's side. */
/** Halvard of Aurora Isle, which may be on too, is 161 on this dock. */
const BARRY = 162;
const HIDE_BARRY = f('FLAG_HIDE_CANALAVE_BARRY');

const move = (s: Script, who: number, name: string) => {
  s.applyMovement(who, mv(name));
  s.waitMovement();
};

/** After the boat home: Barry has heard of the League, once. His scene is Canalave's own (its frame script): the rival is Sinnoh's there. */
export function barryOnTheDock(s: Script): void {
  s.if(eq(LEAGUE, L.TOLD), (s) => s.setVarFromValue(LEAGUE, L.DOCK));
}

/** The sailor on New Bark's shore has a word for Johto's Champion, until the first trip home. */
export function sailorsWord(s: Script): void {
  s.if(eq(LEAGUE, L.TOLD), (s) => line(s, t('Text_NewBarkSailorChampion')));
}

export default [
  // The Hall of Fame's first visit (HeartGold's own two flags with it). Professor Oak does not wait in Olivine's port
  // with the way to Kanto, and the friend is at Elm's.
  label('hgss:scr_seq_T10R0701/off_1b4', (s) => s.goTo(label('johto:HallOfFame_First'))),
  label('johto:HallOfFame_First', (s) => {
    s.if(not(hf('FLAG_GAME_CLEAR')), (s) => {
      s.setFlag(hf('FLAG_UNK_998'));
      s.setFlag(hf('FLAG_HIDE_OLIVINE_PORT_OAK'));
      s.setVarFromValue(hv('VAR_UNK_411A'), 0);
      s.clearFlag(HIDE_FRIEND);
      s.setVarFromValue(LEAGUE, L.WON);
    });
    s.clearFlag(hf('FLAG_UNK_25F'));
    s.return();
  }),

  // Elm's lab opens with the two of them by the table, unless the eight Badges' scene is still due there.
  label('johto:ElmsLab_OnResume', (s) => {
    s.if(eq(LEAGUE, L.WON), (s) => {
      s.if(ne(hv('VAR_SCENE_ELMS_LAB'), 8), (s) => {
        s.setPosition(ELM, 4, 0, 5, DIR.DOWN);
        s.setPosition(FRIEND, 5, 0, 6, DIR.DOWN);
      });
    });
    s.goTo(label('hgss:scr_seq_T20R0101_010'));
  }),

  label('johto:ElmsLab_Champion', (s) => {
    s.lockAll();
    s.bufferPlayerName(0);
    move(s, PLAYER, 'MV_LabIn');
    s.if(not(HIDE_FRIEND), (s) => {
      move(s, FRIEND, 'MV_Spots');
      say(s, t('Text_FriendChampion'));
    });
    move(s, PLAYER, 'MV_LabToElm');
    line(s, t('Text_ElmChampion'));
    line(s, t('Text_ElmChampionRowan'));
    line(s, t('Text_ElmChampionLance'));
    say(s, t('Text_ElmChampionShip'));
    s.if(not(HIDE_FRIEND), (s) => {
      say(s, t('Text_FriendTells'));
      move(s, FRIEND, 'MV_FriendLeavesLab');
      s.removeObject(FRIEND);
      s.setFlag(HIDE_FRIEND);
      s.playSe(SE_LEAVE);
    });
    s.setVarFromValue(LEAGUE, L.TOLD);
    // What Mt. Moon's scene sets: the rival is in the Den.
    s.clearFlag(hf('FLAG_HIDE_DRAGONS_DEN_RIVAL'));
    s.setVarFromValue(hv('VAR_UNK_40FC'), 1);
    s.releaseAll();
    s.end();
  }),

  // Elm after the League, in the place of the S.S. Ticket: the Egg's own is still worth an Everstone.
  label('hgss:scr_seq_T20R0101/off_526', (s) => s.goTo(label('johto:ElmsLab_AfterLeague'))),
  label('johto:ElmsLab_AfterLeague', (s) => {
    s.if(not(hf('FLAG_UNK_072')), (s) => {
      s.if(hf('FLAG_SYS_HATCHED_TOGEPI_EGG'), (s) => {
        s.getFirstNonEggInParty(RESULT);
        s.getPartyMonSpecies(RESULT, RESULT);
        for (const n of EGGS_OWN) s.if(eq(RESULT, n), (s) => s.goTo(label('hgss:scr_seq_T20R0101/off_599')));
      });
    });
    s.bufferPlayerName(0);
    say(s, t('Text_ElmLater'));
    s.releaseAll();
    s.end();
  }),

  label('johto:Canalave_Barry', (s) => {
    s.lockAll();
    s.bufferPlayerName(0);
    s.bufferRivalName(1);
    s.clearFlag(HIDE_BARRY);
    s.addObject(BARRY);
    s.callCommonScript(label('platinum:CommonScript_SetRivalBGM'));
    move(s, BARRY, 'MV_BarryRunsIn');
    line(s, t('Text_BarryHeard'));
    line(s, t('Text_BarryTwo'));
    say(s, t('Text_BarryFine'));
    move(s, BARRY, 'MV_BarryRunsOff');
    s.removeObject(BARRY);
    s.setFlag(HIDE_BARRY);
    s.fadeOutBgm(0, 30);
    s.stopMusic(0);
    s.playDefaultMusic();
    s.setVarFromValue(LEAGUE, L.HOME);
    s.releaseAll();
    s.end();
  }),

  // The League's rankings are friends' and Wi-Fi's.
  label('hgss:scr_seq_T10R0101_007', (s) => {
    greet(s);
    say(s, t('Text_RankingsOff'));
    s.releaseAll();
    s.end();
  }),
];
