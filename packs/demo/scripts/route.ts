// Windmeadow Path and the Glimmer Grove: a scout who battles anyone crossing his row, people who say different
// things by day and by night, a Tonic in the grass; in the grove's clearing the guardian, Wickwing, tests the player
// (the static encounter STATIC_WICKWING: Lv. 7, its set moves, its own music) and leaves the Lantern Spark.
import { encounter, eq, ge, label, ne, type Script, type Text } from '@opensinnoh/script';
import { BATTLE, f, fanfare, LANTERN_SPARK, line, move, NIGHT, RESULT, S, say, SOUND, STORY, t, talk, TONIC, WICKWING } from './lib/common.ts';

const ITEM = 3;
const GUARDIAN = 0;
const HIDE_GUARDIAN = f('FLAG_HIDE_WICKWING');

const sign = (name: string, text: Text) =>
  label(`demo:${name}`, (s) => {
    s.lockAll();
    say(s, text);
    s.releaseAll();
    s.end();
  });

/** By day or by night. */
const daily = (s: Script, day: Text, night: Text) => {
  s.getTimeOfDay(RESULT);
  s.if(ge(RESULT, NIGHT), (s) => say(s, night), (s) => say(s, day));
};

export default [
  label('demo:Route_Scout', (s) => s.goTo(label('demo:Battles_Trainer'))),
  label('demo:Route_Pia', (s) => talk(s, (s) => daily(s, t('Route_Text_Pia'), t('Route_Text_PiaNight')))),
  label('demo:Route_Gus', (s) => talk(s, (s) => say(s, t('Route_Text_Gus')))),
  label('demo:Route_Item', (s) => {
    s.lockAll();
    s.bufferPlayerName(0);
    s.addItem(TONIC, 1, RESULT);
    fanfare(s, SOUND.FANFARE_ITEM, t('Route_Text_Item'));
    s.setFlag(f('FLAG_ROUTE_ITEM'));
    s.removeObject(ITEM);
    s.releaseAll();
    s.end();
  }),
  sign('Route_Sign', t('Route_Text_Sign')),
  sign('Route_GroveSign', t('Route_Text_GroveSign')),
  sign('Grove_Tablet', t('Grove_Text_Tablet')),
  sign('Grove_Shrine', t('Grove_Text_Shrine')),

  // The guardian: stepping into the clearing (or talking to it) while the lantern waits for its spark.
  label('demo:Grove_Wickwing', (s) => {
    s.lockAll();
    s.if(ne(STORY, S.COMPANION), (s) => {
      s.releaseAll();
      s.end();
    });
    move(s, GUARDIAN, 'MV_EXCLAIM');
    s.drawPokemonPreview(WICKWING, 0);
    s.playCry(WICKWING, 0);
    s.waitCry();
    line(s, t('Grove_Text_Appears'));
    s.closeMessage();
    s.removePokemonPreview();
    s.opensinnohStaticBattle(encounter('demo:STATIC_WICKWING'));
    s.getBattleResult(RESULT);
    s.if(eq(RESULT, BATTLE.LOST), (s) => blackOut(s));
    s.if(eq(RESULT, BATTLE.DRAW), (s) => blackOut(s));
    s.if(ge(RESULT, BATTLE.FLED), (s) => {
      say(s, t('Grove_Text_Waits'));
      s.releaseAll();
      s.end();
    });
    s.if(eq(RESULT, BATTLE.CAUGHT), (s) => say(s, t('Grove_Text_Caught')), (s) => say(s, t('Grove_Text_Won')));
    s.removeObject(GUARDIAN);
    s.setFlag(HIDE_GUARDIAN);
    s.bufferPlayerName(0);
    say(s, t('Grove_Text_Spark'));
    s.addItem(LANTERN_SPARK, 1, RESULT);
    fanfare(s, SOUND.FANFARE_ITEM, t('Grove_Text_GotSpark'));
    say(s, t('Grove_Text_Home'));
    s.setVarFromValue(STORY, S.SPARK);
    s.releaseAll();
    s.end();
  }),
];

function blackOut(s: Script): void {
  s.blackOutFromBattle();
  s.releaseAll();
  s.end();
}
