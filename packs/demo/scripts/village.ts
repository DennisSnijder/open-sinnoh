// Mossbrook Village: the warden by the dark lantern gives the player a companion and sends them to the grove;
// bringing back the guardian's spark lights the lantern, and the festival (and its music) begins.
import { eq, ge, label, lt, ne, not, type Script } from '@opensinnoh/script';
import { CAPTURE_ORB, f, fanfare, flash, line, move, NIGHT, PLAYER, RESULT, S, say, SOUND, STORY, t, talk, TONIC, v, YES } from './lib/common.ts';

const WARDEN = 0;
const FRIEND = 1;
const LANTERN_LIGHT = 5;
const HIDE_FRIEND = f('FLAG_HIDE_FRIEND');
const HIDE_LANTERN_LIGHT = f('FLAG_HIDE_LANTERN_LIGHT');
/** The lantern is lit: the village's festival music (the zone's `altMusic`). */
const LANTERN_LIT = f('FLAG_LANTERN_LIT');
const HIDE_STARGAZER = f('FLAG_HIDE_STARGAZER');
const GAME_COMPLETED = f('FLAG_GAME_COMPLETED');
const SPECIES = v('VAR_0x8004');
const CHOOSE = label('demo:Village_ChooseCompanion');
const STARTER = label('demo:Village_StarterScene');
const ENDING = label('demo:Village_EndingScene');

const names = (s: Script) => {
  s.bufferPlayerName(0);
  s.bufferRivalName(1);
};

/** What the warden says: the starter scene, the ending, or a line between. */
const warden = (s: Script) => {
  s.if(lt(STORY, S.COMPANION), (s) => s.goTo(STARTER));
  s.if(eq(STORY, S.SPARK), (s) => s.goTo(ENDING));
  names(s);
  s.if(eq(STORY, S.LIT), (s) => say(s, t('Village_Text_WardenAfter')), (s) => say(s, t('Village_Text_WardenWait')));
  s.releaseAll();
  s.end();
};

export default [
  // A stargazer comes out at night (the zone's objects are placed after this).
  label('demo:Village_OnTransition', (s) => {
    s.getTimeOfDay(RESULT);
    s.if(ge(RESULT, NIGHT), (s) => s.clearFlag(HIDE_STARGAZER), (s) => s.setFlag(HIDE_STARGAZER));
    s.end();
  }),

  // Talking to the warden.
  label('demo:Village_Warden', (s) => {
    s.playSe(SOUND.SE_SELECT);
    s.lockAll();
    s.facePlayer();
    warden(s);
  }),

  // Walking into the square calls the warden over (before the companion, and with the spark).
  label('demo:Village_WardenCalls', (s) => {
    s.lockAll();
    names(s);
    move(s, WARDEN, 'MV_EXCLAIM');
    say(s, t('Village_Text_WardenCall'));
    move(s, WARDEN, 'MV_FACE_UP');
    warden(s);
  }),

  // The north road, before a companion: the warden calls the player back.
  label('demo:Village_Gate', (s) => {
    s.lockAll();
    names(s);
    say(s, t('Village_Text_Gate'));
    move(s, PLAYER, 'MV_PLAYER_BACK');
    s.releaseAll();
    s.end();
  }),

  // The warden's tale, the choice of a companion in the crate of lanterns, the friend's dash, and the supplies.
  label(STARTER.id, (s) => {
    names(s);
    line(s, t('Village_Text_Warden1'));
    say(s, t('Village_Text_Warden2'));
    s.goTo(CHOOSE);
  }),
  label(CHOOSE.id, (s) => {
    s.startChooseStarterScene();
    s.message(t('Village_Text_WardenConfirm'));
    s.showYesNoMenu(RESULT);
    s.closeMessage();
    s.if(ne(RESULT, YES), (s) => s.goTo(CHOOSE));
    s.saveChosenStarter();
    s.getPlayerStarterSpecies(SPECIES);
    s.givePokemon(SPECIES, 5, 0, RESULT);
    s.bufferPartyMonSpecies(2, 0);
    fanfare(s, SOUND.FANFARE_COMPANION, t('Village_Text_GotCompanion'));
    s.if(not(HIDE_FRIEND), (s) => {
      move(s, FRIEND, 'MV_EXCLAIM');
      say(s, t('Village_Text_FriendWants'));
      move(s, FRIEND, 'MV_FRIEND_LEAVE');
      s.removeObject(FRIEND);
      s.setFlag(HIDE_FRIEND);
    });
    say(s, t('Village_Text_WardenItems'));
    s.addItem(CAPTURE_ORB, 5, RESULT);
    s.addItem(TONIC, 3, RESULT);
    fanfare(s, SOUND.FANFARE_ITEM, t('Village_Text_GotItems'));
    say(s, t('Village_Text_WardenSend'));
    s.setVarFromValue(STORY, S.COMPANION);
    s.releaseAll();
    s.end();
  }),

  // The spark lights the lantern; the friend runs back; the festival begins.
  label(ENDING.id, (s) => {
    names(s);
    say(s, t('Village_Text_WardenSpark'));
    say(s, t('Village_Text_HoldSpark'));
    flash(s, (s) => {
      s.clearFlag(HIDE_LANTERN_LIGHT);
      s.addObject(LANTERN_LIGHT);
      s.setFlag(LANTERN_LIT);
    });
    s.playFanfare(SOUND.FANFARE_LANTERN);
    s.waitFanfare();
    // The friend runs back from the north (they left after the starter scene).
    s.if(HIDE_FRIEND, (s) => {
      s.clearFlag(HIDE_FRIEND);
      s.setObjectEventPos(FRIEND, 17, 32 + 13);
      s.addObject(FRIEND);
      move(s, FRIEND, 'MV_FRIEND_ARRIVE');
    });
    say(s, t('Village_Text_FriendBack'));
    say(s, t('Village_Text_WardenThanks'));
    s.playDefaultMusic();
    say(s, t('Village_Text_TheEnd'));
    s.setVarFromValue(STORY, S.LIT);
    s.setFlag(GAME_COMPLETED);
    s.releaseAll();
    s.end();
  }),

  label('demo:Village_Friend', (s) =>
    talk(s, (s) => {
      names(s);
      s.if(eq(STORY, S.LIT), (s) => say(s, t('Village_Text_FriendAfter')), (s) => say(s, t('Village_Text_FriendBefore')));
    }),
  ),
  label('demo:Village_Bram', (s) => talk(s, (s) => s.if(eq(STORY, S.LIT), (s) => say(s, t('Village_Text_BramAfter')), (s) => say(s, t('Village_Text_Bram'))))),
  label('demo:Village_Lina', (s) =>
    talk(s, (s) =>
      s.switch(STORY, { [S.COMPANION]: (s) => say(s, t('Village_Text_LinaCompanion')), [S.SPARK]: (s) => say(s, t('Village_Text_LinaCompanion')), [S.LIT]: (s) => say(s, t('Village_Text_LinaAfter')) }, (s) => say(s, t('Village_Text_Lina'))),
    ),
  ),
  label('demo:Village_Hedda', (s) =>
    talk(s, (s) => {
      s.getTimeOfDay(RESULT);
      s.if(ge(RESULT, NIGHT), (s) => say(s, t('Village_Text_HeddaNight')), (s) => say(s, t('Village_Text_Hedda')));
    }),
  ),
  label('demo:Village_Stargazer', (s) => talk(s, (s) => say(s, t('Village_Text_Stargazer')))),

  // The old lantern (its tile, and its light once lit).
  label('demo:Village_Lantern', (s) => {
    s.lockAll();
    s.if(LANTERN_LIT, (s) => say(s, t('Village_Text_LanternLit')), (s) => say(s, t('Village_Text_LanternDark')));
    s.releaseAll();
    s.end();
  }),
  ...(
    [
      ['Village_Sign', 'Village_Text_Sign'],
      ['Village_CottageSign', 'Village_Text_CottageSign'],
      ['Village_CottageDoor', 'Village_Text_CottageDoor'],
    ] as const
  ).map(([name, text]) =>
    label(`demo:${name}`, (s) => {
      s.lockAll();
      say(s, t(text));
      s.releaseAll();
      s.end();
    }),
  ),
];
