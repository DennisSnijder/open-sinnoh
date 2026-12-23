// Shared by the expansion's scripts (a subfolder: `opensinnoh build` compiles only scripts/*.ts).
import { flag, label, map, movement, text, variable, type Script, type Text } from '@opensinnoh/script';

export const t = (name: string) => text(`johto:${name}`);
export const f = (name: string) => flag(`johto:${name}`);
export const v = (name: string) => variable(`johto:${name}`);
export const mv = (name: string) => movement(`johto:${name}`);
/** Platinum's and the `hgss` add-on's (HeartGold's) flags and vars. */
export const pf = (name: string) => flag(`platinum:${name}`);
export const pv = (name: string) => variable(`platinum:${name}`);
export const hf = (name: string) => flag(`hgss:${name}`);
export const hv = (name: string) => variable(`hgss:${name}`);

export const RESULT = pv('VAR_RESULT');
/** show_yes_no_menu writes 0 for YES. */
export const YES = 0;
export const PLAYER = 255;
/** `warp` and the boat's facing on arrival (decomp DIR_*). */
export const DIR = { UP: 0, DOWN: 1, LEFT: 2, RIGHT: 3 } as const;
/** BOAT_TRAVEL_DIR_*: leaving Canalave (the ship by the player sails south), and arriving there. */
export const BOAT = { TO_CANALAVE: 0, FROM_CANALAVE: 3 } as const;

/**
 * The trip, one saved var: 0 never sailed; 1 arrived in Johto (HeartGold's new game and its finished intro set:
 * arrive.ts); 2 Elm's partner taken (0.1.0 stopped here, with Mr. Pokémon away); 3 on Mr. Pokémon's errand; 4 the
 * errand done, the thief named and Route 30 open north (errand.ts).
 */
export const JOHTO = variable('johto:VAR_JOHTO');
export const J = { ARRIVED: 1, PARTNER: 2, ERRAND: 3, ERRAND_DONE: 4 } as const;

/** Where the boats land: New Bark's east shore and Canalave's dock (the Iron Island boat's spot). */
export const NEW_BARK = map('hgss:MAP_NEW_BARK');
export const NEW_BARK_SHORE = { x: 699, z: 400 } as const;
export const CANALAVE = map('platinum:MAP_HEADER_CANALAVE_CITY');
export const CANALAVE_DOCK = { x: 44, z: 751 } as const;

/** Sounds by number, in the game of the zone a script runs in: SEQ_SE_DP_SELECT is 1500 in both. */
export const SE_SELECT = 1500;
/** HeartGold's SEQ_ME_POKEGET: a Pokémon received (a script in a Johto zone plays HeartGold's sounds). */
export const HG_FANFARE_POKEMON = 1187;

/** HeartGold's SEQ_SE_GS_PHONE0, a phone ringing. */
export const HG_SE_RING = 2168;

/** HeartGold's new game script (scr_seq_0149, script 9600): the hide flags a new game starts with. */
export const HG_NEW_GAME = label('hgss:scr_seq_0149_000');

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

/** Talking to someone: the blip, the field held, the speaker turned to the player. */
export function greet(s: Script): void {
  s.playSe(SE_SELECT);
  s.lockAll();
  s.facePlayer();
}

/** A call on the Pokétch: it rings twice, then the lines. */
export function call(s: Script, ...lines: Text[]): void {
  s.lockAll();
  for (let i = 0; i < 2; i++) {
    s.playSe(HG_SE_RING);
    s.waitSe(HG_SE_RING);
  }
  s.bufferPlayerName(0);
  lines.forEach((l, i) => (i < lines.length - 1 ? line(s, l) : say(s, l)));
}
