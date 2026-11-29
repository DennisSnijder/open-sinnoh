// Shared by the expansion's scripts (a subfolder: `opensinnoh build` compiles only scripts/*.ts).
import { encounter, flag, item, species, text, variable, type Script, type Text } from '@opensinnoh/script';

export const t = (name: string) => text(`fogbound-valley:${name}`);
export const f = (name: string) => flag(`fogbound-valley:${name}`);
export const pv = (name: string) => variable(`platinum:${name}`);

export const RESULT = pv('VAR_RESULT');
/** show_yes_no_menu writes 0 for YES. */
export const YES = 0;
export const PLAYER = 255;
/** Decomp LOCALID_CAMERA: the free camera object add_free_camera places. */
export const CAMERA = 0xf1;

/**
 * The quest, one saved var (the Route 210 elder's lines, the stones and the finale all read it):
 * 0 not started, 1 sent into the valley, 2 Corwin found, 3 and 4 the Stones of Dusk and Noon read,
 * 5 the Stone of Dawn read and the dragon awake, 6 the dragon caught or defeated (the mist lifts), 7 rewarded.
 */
export const QUEST = variable('fogbound-valley:VAR_FOGBOUND_QUEST');
export const Q = { SENT: 1, FOUND: 2, DUSK: 3, NOON: 4, AWAKE: 5, DONE: 6, REWARDED: 7 } as const;
export const CELESTIC = pv('VAR_CELESTIC_TOWN_STATE');

export const DRAGONITE = species('platinum:SPECIES_DRAGONITE');
/** The dragon's battle (data.json `staticEncounters`): Lv. 50, its set moves, a Lum Berry, the legendary music. */
export const DRAGONITE_ENCOUNTER = encounter('fogbound-valley:DRAGONITE');
export const DRACO_PLATE = item('platinum:ITEM_DRACO_PLATE');

/** ROM sounds and music by sequence number (`sequences` sourceIndex). */
export const SE_SELECT = 1500; // SEQ_SE_DP_SELECT, the talk blip
export const SE_SPARKLE = 1394; // SEQ_SE_PL_KIRAKIRA
export const SE_WIND = 2121; // SEQ_SE_DP_KAZE
export const SEQ_EV_LEGEND = 1149;
export const FANFARE_ITEM = 1158; // SEQ_FANFA4, an item received
/** scr_cmd_29f's mode: fade the music, a long rumble with a decaying camera shake, the music back. */
export const RUMBLE = 1;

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

/** A full-screen flash: to white quickly, then back (`behind`: what changes while the screen is white). */
export function flash(s: Script, behind?: (s: Script) => void): void {
  s.fadeScreen(2, 1, 0, 1);
  s.waitFadeScreen();
  behind?.(s);
  s.fadeScreen(8, 2, 1, 1);
  s.waitFadeScreen();
}
