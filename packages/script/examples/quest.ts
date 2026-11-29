import { eq, flag, label, text, variable, type Script, type Text } from '@opensinnoh/script';

const TALKED = flag('fixture:FLAG_TALKED_TO_HELPER');
const RESULT = variable('fixture:VAR_RESULT');
const YES = 0; // show_yes_no_menu writes 0 for YES

// A helper is a plain function: say a line and wait for a button.
const say = (s: Script, line: Text) => {
  s.message(line);
  s.waitButton();
};

export default [
  label('fixture:Quest_Healer', (s) => {
    s.lockAll();
    s.facePlayer();
    s.if(TALKED, (s) => say(s, text('fixture:Text_HelperAgain')), (s) => {
      s.message(text('fixture:Text_HealerAsk'));
      s.showYesNoMenu(RESULT);
      s.if(eq(RESULT, YES), (s) => {
        s.setFlag(TALKED);
        s.healParty();
        say(s, text('fixture:Text_HealerDone'));
      }, (s) => say(s, text('fixture:Text_HealerBye')));
    });
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),
];
