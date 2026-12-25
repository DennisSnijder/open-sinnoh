// The island: its people, the three lanterns (reef, then wood, then cave: any other order and a cold breath blows them
// all out), the fire, the tideline, and what the seasons of the quest change.
import { eq, ge, item, label, not, type Script } from '@opensinnoh/script';
import {
  ask, ball, battle, CAMERA, DIR, done, f, FANFARE_ITEM, give, LAMPS, line, lookUp, move, NIGHT, own, pv, Q, QUEST, RESULT, rival, RUMBLE, say, SE_SELECT, SE_SPARKLE,
  SE_WIND, shore, sight, t, talk, v, veil, zone,
} from './lib/common.ts';

const LOG_READ = f('FLAG_READ_LOG');
/** The day of the last find at the tideline, and of the last practice battle: get_day_of_week's number and one. */
const [TIDE, SPAR] = [v('VAR_TIDE'), v('VAR_SPAR')];
/** What the sea brings, Sunday first. */
const FINDS = ['ITEM_BIG_PEARL', 'ITEM_HEART_SCALE', 'ITEM_STARDUST', 'ITEM_BLUE_SHARD', 'ITEM_PEARL', 'ITEM_RED_SHARD', 'ITEM_STARDUST'];

/** The lanterns in the order that keeps a boat off the reef; `light` is the flame's object in the lantern's zone. */
const LANTERNS = [
  { name: 'Reef', dark: f('FLAG_DARK_REEF'), light: 20 },
  { name: 'Wood', dark: f('FLAG_DARK_WOOD'), light: 21 },
  { name: 'Cave', dark: f('FLAG_DARK_CAVE'), light: 20 },
];
const outdoors = LANTERNS.slice(0, 2);
const inCave = LANTERNS.slice(2);

const lantern = (which: (typeof LANTERNS)[number], order: number) =>
  label(own(`Lantern_${which.name}`), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.if(not(which.dark), (s) => {
      say(s, t('LanternLit'));
      done(s);
    });
    s.if(eq(QUEST, 0), (s) => {
      say(s, t('LanternCold'));
      done(s);
    });
    ask(s, t('LanternAsk'));
    s.playSe(SE_SPARKLE);
    s.clearFlag(which.dark);
    s.addObject(which.light);
    say(s, t('LanternTook'));
    s.if(eq(LAMPS, order), (s) => {
      s.setVarFromValue(LAMPS, order + 1);
      if (order === LANTERNS.length - 1) {
        s.setVarFromValue(QUEST, Q.LIT);
        s.setFlag(f('FLAG_ICE_GONE'));
        s.scrCmd29f(RUMBLE);
        say(s, t('LanternAll'));
      }
      done(s);
    });
    s.playSe(SE_WIND);
    s.waitTime(20, RESULT);
    for (const l of order < 2 ? outdoors : inCave) s.if(not(l.dark), (s) => s.removeObject(l.light));
    for (const l of LANTERNS) s.setFlag(l.dark);
    s.setVarFromValue(LAMPS, 0);
    say(s, t('LanternOut'));
    done(s);
  });

/** Runs `then` for the day of the week, unless it already ran for `last` today. */
function onceADay(s: Script, last: ReturnType<typeof v>, then: (s: Script, day: number) => void, otherwise: (s: Script) => void): void {
  s.getDayOfWeek(RESULT);
  for (let day = 0; day < 7; day++) {
    s.if(eq(RESULT, day), (s) => {
      s.if(eq(last, day + 1), (s) => {
        otherwise(s);
        done(s);
      });
      then(s, day);
      s.setVarFromValue(last, day + 1);
      done(s);
    });
  }
}

export default [
  /** The visitor by the lamp comes at night, if she was not caught. */
  label(own('Lit_OnTransition'), (s) => {
    s.setFlag(f('FLAG_HIDE_VISIT'));
    s.getTimeOfDay(RESULT);
    s.if(ge(RESULT, NIGHT), (s) => s.if(not(f('FLAG_CAUGHT')), (s) => s.clearFlag(f('FLAG_HIDE_VISIT'))));
    s.end();
  }),
  /** Under a roof: what the sky will be on the way out. */
  label(own('Inside_OnTransition'), (s) => {
    lookUp(s);
    s.end();
  }),

  // The first steps ashore: a look over the beach.
  label(own('Isle_Arrival'), (s) => {
    s.lockAll();
    s.setVarFromValue(v('VAR_ARRIVED'), 1);
    s.getPlayerMapPos(pv('VAR_0x8000'), pv('VAR_0x8001'));
    s.addFreeCamera(pv('VAR_0x8000'), pv('VAR_0x8001'));
    move(s, CAMERA, 'ArrivalPan');
    say(s, t('ArriveFirst'));
    move(s, CAMERA, 'ArrivalBack');
    s.restoreCamera();
    done(s);
  }),

  label(own('Linnea'), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    s.if(ge(QUEST, Q.SEEN), (s) => {
      s.getTimeOfDay(RESULT);
      s.if(ge(RESULT, NIGHT), (s) => say(s, t('LinneaAfterNight')), (s) => say(s, t('LinneaAfterDay')));
      done(s);
    });
    s.if(eq(QUEST, Q.LIT), (s) => {
      say(s, t('LinneaThree'));
      done(s);
    });
    s.if(eq(QUEST, Q.ASKED), (s) => {
      s.if(eq(LAMPS, 2), (s) => say(s, t('LinneaTwo')), (s) => s.if(eq(LAMPS, 1), (s) => say(s, t('LinneaOne')), (s) => say(s, t('LinneaHint'))));
      done(s);
    });
    line(s, t('LinneaHello'));
    line(s, t('LinneaLamps'));
    ask(s, t('LinneaAsk'), t('LinneaNo'));
    line(s, t('LinneaYes'));
    s.bufferPlayerName(0);
    s.message(t('LighterGot'));
    s.playFanfare(FANFARE_ITEM);
    s.waitFanfare();
    s.waitButton();
    s.closeMessage();
    s.setVarFromValue(QUEST, Q.ASKED);
    done(s);
  }),

  /** The brother of the Petrel's skipper: he hears what the log says. */
  label(own('Osvald'), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    s.if(LOG_READ, (s) => say(s, t('OsvaldLit')), (s) => say(s, t('Osvald')));
    done(s);
  }),

  ...LANTERNS.map(lantern),
  sight('IceWall', 'IceWall'),
  sight('TowerDark', 'TowerDark'),
  sight('TowerLit', 'TowerLit'),
  sight('Nameplate', 'Nameplate'),
  sight('Sign', 'Sign'),
  sight('Snowman', 'Snowman'),
  talk('VisitorMother', 'VisitorMother'),
  talk('VisitorChild', 'VisitorChild'),

  label(own('Telescope'), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.if(eq(QUEST, Q.SEEN), (s) => s.getTimeOfDay(RESULT), (s) => s.setVarFromValue(RESULT, NIGHT));
    s.if(ge(RESULT, NIGHT), (s) => say(s, t('Telescope')), (s) => say(s, t('TelescopeDay')));
    done(s);
  }),

  // A rest by the fire heals the party. On the lit island it also lets the sky catch up with the clock.
  label(own('Fire'), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    ask(s, t('Fire'));
    veil(s, 'black', (s) => {
      s.healParty();
      s.if(ge(QUEST, Q.SEEN), (s) => {
        lookUp(s);
        s.warp(zone('ISLE_LIT'), 0, ...shore(27, 49), DIR.UP);
      });
    });
    say(s, t('FireRested'));
    done(s);
  }),

  label(own('Tideline'), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    onceADay(
      s,
      TIDE,
      (s, day) => {
        line(s, t('TideFind'));
        give(s, item(`platinum:${FINDS[day]!}`));
      },
      (s) => say(s, t('TideNone')),
    );
    done(s);
  }),

  ...rival('Anders', 'AndersLit'),
  ...rival('Brand'),
  // Solveig came for the light. After the first battle she is good for one a day.
  label(own('Solveig'), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    onceADay(
      s,
      SPAR,
      (s) => {
        s.if(f('FLAG_BEAT_SOLVEIG'), (s) => ask(s, t('SolveigAgain'), t('SolveigAfter')), (s) => say(s, t('SolveigIntro')));
        battle(s, 'Solveig');
        say(s, t('SolveigAfter'));
      },
      (s) => say(s, t('SolveigAfter')),
    );
    done(s);
  }),

  ball('Item_IceHeal', 'platinum:ITEM_ICE_HEAL', 30, f('FLAG_ITEM_ICE_HEAL')),
  ball('Item_StarPiece', 'platinum:ITEM_STAR_PIECE', 31, f('FLAG_ITEM_STAR_PIECE')),
  ball('Item_NeverMeltIce', 'platinum:ITEM_NEVERMELTICE', 30, f('FLAG_ITEM_NEVERMELTICE')),

  // The keeper's house, and the wreck in the cave.
  label(own('Log'), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    ask(s, t('LogCover'));
    line(s, t('LogOne'));
    say(s, t('LogLast'));
    s.setFlag(LOG_READ);
    done(s);
  }),
  sight('Stove', 'Stove'),
  sight('ModelBoat', 'ModelBoat'),
  sight('Bed', 'Bed'),
  sight('Wreck', 'Wreck'),
];
