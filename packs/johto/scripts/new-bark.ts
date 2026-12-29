// New Bark Town: the sailor on the east shore takes the player home; Professor Elm welcomes the trainer from Sinnoh
// and gives a Johto partner; the friend next door and Mom (now a kind neighbour) greet the visitor. Patched onto the
// add-on's objects (patches.json); every other script of the town runs as HeartGold has it.
import { eq, ge, label, ne, not, species, type Script } from '@opensinnoh/script';
import { barryOnTheDock, sailorsWord } from './league.ts';
import { BOAT, CANALAVE, CANALAVE_DOCK, DIR, f, greet, HG_FANFARE_POKEMON, hf, hv, J, JOHTO, line, RESULT, say, SE_SELECT, t, YES } from './lib/common.ts';

/** Johto's partners, as HeartGold's Elm offers them, at the band of a trainer with no Johto badge (data.json levelRules). */
const PARTNERS = [
  { species: species('platinum:SPECIES_CHIKORITA'), number: 152, ask: 'Text_ElmAskChikorita', got: 'Text_GotChikorita' },
  { species: species('platinum:SPECIES_CYNDAQUIL'), number: 155, ask: 'Text_ElmAskCyndaquil', got: 'Text_GotCyndaquil' },
  { species: species('platinum:SPECIES_TOTODILE'), number: 158, ask: 'Text_ElmAskTotodile', got: 'Text_GotTotodile' },
] as const;
const PARTNER_LEVEL = 45;
const PARTY_SIZE = 6;
/** SPECIES_TOGEPI. */
const TOGEPI = 175;

const MET_FRIEND = f('FLAG_MET_FRIEND');
const MET_MOM = f('FLAG_MET_MOM');

/** Elm hands over one partner: the party gets it, HeartGold's story learns which one (the rival takes the next). */
function givePartner(s: Script, p: (typeof PARTNERS)[number]): void {
  s.givePokemon(p.species, PARTNER_LEVEL, 0, RESULT);
  s.playFanfare(HG_FANFARE_POKEMON);
  s.message(t(p.got));
  s.waitFanfare();
  s.waitButton();
  s.setVarFromValue(hv('VAR_PLAYER_STARTER'), p.number);
  s.setFlag(hf('FLAG_GOT_STARTER'));
  s.setVarFromValue(JOHTO, J.PARTNER);
}

export default [
  label('johto:NewBark_Sailor', (s) => {
    greet(s);
    sailorsWord(s);
    s.message(t('Text_NewBarkSailorAsk'));
    s.showYesNoMenu(RESULT);
    s.if(ne(RESULT, YES), (s) => {
      say(s, t('Text_NewBarkSailorStay'));
      s.releaseAll();
      s.end();
    });
    say(s, t('Text_NewBarkSailorAboard'));
    s.playBoatCutscene(BOAT.TO_CANALAVE, DIR.LEFT, CANALAVE, CANALAVE_DOCK.x, CANALAVE_DOCK.z);
    say(s, t('Text_CanalaveHome'));
    barryOnTheDock(s);
    s.releaseAll();
    s.end();
  }),

  label('johto:ElmsLab_Elm', (s) => {
    // Once the partner is taken, Elm is HeartGold's Elm. He hears that the Togepi Egg hatched when a Togepi walks in
    // first and no Egg is left in the party (HeartGold marks it as it hatches).
    s.if(ge(JOHTO, J.PARTNER), (s) => {
      s.if(hf('FLAG_GOT_EGG_FROM_ELMS_ASSISTANT'), (s) => {
        s.countPartyEggs(RESULT);
        s.if(eq(RESULT, 0), (s) => {
          s.getFirstNonEggInParty(RESULT);
          s.getPartyMonSpecies(RESULT, RESULT);
          s.if(eq(RESULT, TOGEPI), (s) => s.setFlag(hf('FLAG_SYS_HATCHED_TOGEPI_EGG')));
        });
      });
      s.goTo(label('hgss:scr_seq_T20R0101_000'));
    });
    greet(s);
    s.bufferPlayerName(0);
    line(s, t('Text_ElmWelcome'));
    line(s, t('Text_ElmRowan'));
    line(s, t('Text_ElmStudy'));
    s.getPartyCount(RESULT);
    s.if(eq(RESULT, PARTY_SIZE), (s) => {
      say(s, t('Text_ElmPartyFull'));
      s.releaseAll();
      s.end();
    });
    line(s, t('Text_ElmOffer'));
    for (const p of PARTNERS) {
      s.message(t(p.ask));
      s.showYesNoMenu(RESULT);
      s.if(eq(RESULT, YES), (s) => {
        givePartner(s, p);
        line(s, t('Text_ElmAfterPartner'));
        line(s, t('Text_ElmErrand'));
        say(s, t('Text_ElmErrandGo'));
        s.setVarFromValue(JOHTO, J.ERRAND);
        s.releaseAll();
        s.end();
      });
    }
    say(s, t('Text_ElmNoneYet'));
    s.releaseAll();
    s.end();
  }),

  label('johto:ElmsLab_Machine', (s) => {
    // The machine with the partners' Poké Balls. HeartGold's starts its choice of a first Pokémon here until one is
    // taken; in Johto Elm hands his partner over himself, so until then it only points to him.
    s.if(ge(JOHTO, J.PARTNER), (s) => s.goTo(label('hgss:scr_seq_T20R0101_012')));
    s.playSe(SE_SELECT);
    s.lockAll();
    say(s, t('Text_ElmMachine'));
    s.releaseAll();
    s.end();
  }),

  label('johto:NewBark_Friend', (s) => {
    // The first greeting is the visitor's; afterwards the friend says what HeartGold's friend says.
    s.if(MET_FRIEND, (s) => s.goTo(label('hgss:scr_seq_T20_004')));
    greet(s);
    s.setFlag(MET_FRIEND);
    line(s, t('Text_FriendHello'));
    line(s, t('Text_FriendSinnoh'));
    say(s, t('Text_FriendElm'));
    s.releaseAll();
    s.end();
  }),

  label('johto:Neighbour_Mom', (s) => {
    greet(s);
    s.if(
      not(MET_MOM),
      (s) => {
        s.setFlag(MET_MOM);
        line(s, t('Text_MomHello'));
        line(s, t('Text_MomChild'));
        say(s, t('Text_MomRest'));
      },
      (s) => {
        s.if(
          ge(JOHTO, J.PARTNER),
          (s) => say(s, t('Text_MomPartner')),
          (s) => say(s, t('Text_MomAgain')),
        );
      },
    );
    s.releaseAll();
    s.end();
  }),
];
