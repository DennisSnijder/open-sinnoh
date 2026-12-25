// Shared by the island's scripts (a subfolder: `opensinnoh build` compiles only scripts/*.ts).
import { eq, flag, ge, item, label, map, movement, text, trainer, variable, type Flag, type ItemRef, type Script, type Text } from '@opensinnoh/script';

type Id = `${string}:${string}`;

export const own = (name: string): Id => `aurora-isle:${name}`;
export const t = (name: string) => text(own(`Text_${name}`));
export const f = (name: string) => flag(own(name));
export const v = (name: string) => variable(own(name));
export const pv = (name: string) => variable(`platinum:${name}`);
export const zone = (name: string) => map(own(name));

/** The island's own tiles start one chunk in: its matrix has a ring of sea around it (source/isle.ts, SHORE). */
export const shore = (x: number, z: number) => [x + 32, z + 32] as const;

/** The quest: 0 not begun, 1 the lighter borrowed, 2 all three lanterns lit, 3 the summit settled, 4 the aurora seen. */
export const QUEST = v('VAR_QUEST');
export const Q = { ASKED: 1, LIT: 2, SETTLED: 3, SEEN: 4 } as const;
/** How many lanterns burn, lit in the right order. */
export const LAMPS = v('VAR_LAMPS');
/** 1 at night: the sky the island loads with once the lamp is lit (its matrix's variant). */
const SKY = v('VAR_NIGHT');

export const RESULT = pv('VAR_RESULT');
/** show_yes_no_menu writes 0 for YES. */
export const YES = 0;
export const PLAYER = 255;
/** Decomp LOCALID_CAMERA: the free camera object add_free_camera places. */
export const CAMERA = 0xf1;
/** Decomp DIR_*. */
export const DIR = { UP: 0, DOWN: 1, LEFT: 2, RIGHT: 3 } as const;
/** Decomp TIMEOFDAY_NIGHT: get_time_of_day's night and late night. */
export const NIGHT = 3;
/** Decomp BATTLE_RESULT_* (get_battle_result). */
export const BATTLE = { WON: 1, LOST: 2, DRAW: 3, CAUGHT: 4, FLED: 5 } as const;

/** The game's sounds and music by sequence number. */
export const SE_SELECT = 1500;
export const SE_SPARKLE = 1394;
export const SE_WIND = 2121;
export const SEQ_EV_LEGEND = 1149;
export const FANFARE_ITEM = 1158;
/** scr_cmd_29f's mode: a long rumble, the music faded for it. */
export const RUMBLE = 1;

/** A line in the message box, waited on (the box stays open for the next one). */
export function line(s: Script, words: Text): void {
  s.message(words);
  s.waitButton();
}

/** A line, waited on and closed. */
export function say(s: Script, words: Text): void {
  line(s, words);
  s.closeMessage();
}

export function done(s: Script): void {
  s.releaseAll();
  s.end();
}

/** A question; `no` runs and ends the script when the answer is no. */
export function ask(s: Script, words: Text, no?: Text): void {
  s.message(words);
  s.showYesNoMenu(RESULT);
  s.closeMessage();
  s.if(eq(RESULT, 1), (s) => {
    if (no) say(s, no);
    done(s);
  });
}

export function move(s: Script, who: number, name: string): void {
  s.applyMovement(who, movement(own(`MV_${name}`)));
  s.waitMovement();
}

/** Fades the screen out (white or black), does `behind`, and fades it in. */
export function veil(s: Script, colour: 'white' | 'black', behind: (s: Script) => void): void {
  const c = colour === 'white' ? 1 : 0;
  s.fadeScreen(6, 1, 0, c);
  s.waitFadeScreen();
  behind(s);
  s.fadeScreen(6, 1, 1, c);
  s.waitFadeScreen();
}

export function blackOut(s: Script): void {
  s.blackOutFromBattle();
  done(s);
}

/** Before every way back onto the lit island: whether it loads with the night's sky. */
export function lookUp(s: Script): void {
  s.getTimeOfDay(RESULT);
  s.if(ge(RESULT, NIGHT), (s) => s.setVarFromValue(SKY, 1), (s) => s.setVarFromValue(SKY, 0));
}

/** The game's own script puts the item in the bag, with its fanfare and lines. */
export function give(s: Script, what: ItemRef, count = 1): void {
  s.opensinnohSetVarFromRecord(pv('VAR_0x8004'), what);
  s.setVarFromValue(pv('VAR_0x8005'), count);
  s.callCommonScript(label('platinum:CommonScript_AddItemQuantityNoLineFeed'));
  s.closeMessage();
}

/** An item ball. */
export function ball(name: string, what: Id, object: number, got: Flag) {
  return label(own(name), (s) => {
    s.lockAll();
    give(s, item(what));
    s.setFlag(got);
    s.removeObject(object);
    done(s);
  });
}

/** Something to read or look at. */
export function sight(name: string, words: string) {
  return label(own(name), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    say(s, t(words));
    done(s);
  });
}

/** Someone who says one line, or another once the lamp burns. */
export function talk(name: string, words: string, after = words) {
  return label(own(name), (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    if (after === words) say(s, t(words));
    else s.if(ge(QUEST, Q.SEEN), (s) => say(s, t(after)), (s) => say(s, t(words)));
    done(s);
  });
}

/** A trainer battle; a lost one ends the script. */
export function battle(s: Script, name: string): void {
  s.startTrainerBattle(trainer(own(`TRAINER_${name.toUpperCase()}`)), 0);
  s.checkWonBattle(RESULT);
  s.if(eq(RESULT, 0), (s) => blackOut(s));
  s.setFlag(f(`FLAG_BEAT_${name.toUpperCase()}`));
}

/**
 * A trainer of the island, by the name of its texts and record: `<name>_Spots` when it sees the player (its record's
 * `approach`), `<name>` when talked to; `lit`: its line once the lamp burns.
 */
export function rival(name: string, lit = `${name}After`) {
  const walked = label(own(`${name}_Walked`));
  const who = trainer(own(`TRAINER_${name.toUpperCase()}`));
  return [
    label(own(`${name}_Spots`), (s) => {
      s.lockAll();
      s.playTrainerEncounterBgm(who);
      s.startApproachingTrainerTask(0);
      s.goTo(walked);
    }),
    label(walked.id, (s) => {
      s.checkIsApproachingTrainerTaskDone(0, RESULT);
      s.if(eq(RESULT, 0), (s) => s.goTo(walked));
      say(s, t(`${name}Intro`));
      battle(s, name);
      done(s);
    }),
    label(own(name), (s) => {
      s.lockAll();
      s.facePlayer();
      s.if(f(`FLAG_BEAT_${name.toUpperCase()}`), (s) => {
        s.if(ge(QUEST, Q.SEEN), (s) => say(s, t(lit)), (s) => say(s, t(`${name}After`)));
        done(s);
      });
      s.playTrainerEncounterBgm(who);
      say(s, t(`${name}Intro`));
      battle(s, name);
      say(s, t(`${name}After`));
      done(s);
    }),
  ];
}
