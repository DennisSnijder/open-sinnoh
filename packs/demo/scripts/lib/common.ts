// Shared by the demo's scripts (a subfolder: `opensinnoh build` compiles only scripts/*.ts).
import { flag, item, movement, species, text, variable, type Script, type Text } from '@opensinnoh/script';

export const t = (name: string) => text(`demo:${name}`);
export const f = (name: string) => flag(`demo:${name}`);
export const v = (name: string) => variable(`demo:${name}`);
export const mv = (name: string) => movement(`demo:${name}`);

export const RESULT = v('VAR_RESULT');
/** show_yes_no_menu writes 0 for YES. */
export const YES = 0;
export const PLAYER = 255;

/**
 * The story, one saved var: 0 asleep, 1 awake (Mum has spoken), 2 a companion chosen (the path is open),
 * 3 the guardian's spark in hand, 4 the lantern lit (the end; the festival goes on).
 */
export const STORY = v('VAR_STORY');
export const S = { ASLEEP: 0, AWAKE: 1, COMPANION: 2, SPARK: 3, LIT: 4 } as const;

/** Decomp TIMEOFDAY_NIGHT: get_time_of_day's night and late night are 3 and 4. */
export const NIGHT = 3;
/** Decomp BATTLE_RESULT_* (get_battle_result). */
export const BATTLE = { WON: 1, LOST: 2, DRAW: 3, CAUGHT: 4, FLED: 5 } as const;

/** The demo's sounds by number (tools/demo/music.ts). */
export const SOUND = { FANFARE_COMPANION: 1210, FANFARE_ITEM: 1211, FANFARE_HEAL: 1212, FANFARE_LANTERN: 1213, SE_SELECT: 1500 } as const;

export const CAPTURE_ORB = item('demo:ITEM_CAPTURE_ORB');
export const TONIC = item('demo:ITEM_TONIC');
export const LANTERN_SPARK = item('demo:ITEM_LANTERN_SPARK');
export const WICKWING = species('demo:SPECIES_WICKWING');

/** A line in the message box, waited on (the box stays open for the next one). */
export function line(s: Script, text: Text): void {
  s.message(text);
  s.waitButton();
}

/** A line in the message box, waited on and closed. */
export function say(s: Script, text: Text): void {
  line(s, text);
  s.closeMessage();
}

/** A person's script: the talk blip, they turn to the player, say their line(s), and the player is free again. */
export function talk(s: Script, body: (s: Script) => void): void {
  s.playSe(SOUND.SE_SELECT);
  s.lockAll();
  s.facePlayer();
  body(s);
  s.releaseAll();
  s.end();
}

/** A movement, waited on. */
export function move(s: Script, who: number, name: string): void {
  s.applyMovement(who, mv(name));
  s.waitMovement();
}

/** Something received with a fanfare: the line shows while it plays. */
export function fanfare(s: Script, seq: number, text: Text): void {
  s.playFanfare(seq);
  s.message(text);
  s.waitFanfare();
  s.waitButton();
  s.closeMessage();
}

/** A full-screen flash to white and back (`behind`: what changes while the screen is white). */
export function flash(s: Script, behind: (s: Script) => void): void {
  s.fadeScreen(2, 1, 0, 1);
  s.waitFadeScreen();
  behind(s);
  s.fadeScreen(8, 2, 1, 1);
  s.waitFadeScreen();
}
