// Shared by the expansion's scripts (a subfolder: `opensinnoh build` compiles only scripts/*.ts).
import { encounter, eq, flag, ge, item, label, map, movement, species, text, trainer, variable, type Flag, type ItemRef, type Script, type Text } from '@opensinnoh/script';

/** A record or label id (`namespace:NAME`). */
type Id = `${string}:${string}`;

export const t = (name: string) => text(`fogbound-valley:${name}`);
export const f = (name: string) => flag(`fogbound-valley:${name}`);
export const pv = (name: string) => variable(`platinum:${name}`);
export const mv = (name: string) => movement(`fogbound-valley:${name}`);
/** One of the expansion's zones, for `warp`. */
export const zone = (name: string) => map(`fogbound-valley:${name}`);
export const ROUTE_210 = map('platinum:MAP_HEADER_ROUTE_210_NORTH');

export const RESULT = pv('VAR_RESULT');
/** show_yes_no_menu writes 0 for YES. */
export const YES = 0;
export const PLAYER = 255;
/** Decomp LOCALID_CAMERA: the free camera object add_free_camera places. */
export const CAMERA = 0xf1;
/** `warp`'s facing on arrival (decomp DIR_*). */
export const DIR = { UP: 0, DOWN: 1, LEFT: 2, RIGHT: 3 } as const;

/**
 * The quest, one saved var (the Route 210 elder's lines, the stones, the woods and the finale all read it):
 * 0 not started, 1 sent into the mist (the Compass lent), 2 Corwin found in the Fogwood, 3 and 4 the Stones of Dusk
 * and Noon read, 5 the Stone of Dawn read and the dragon awake (it waits over Mistmere), 6 the dragon caught or
 * defeated (the mist lifts), 7 rewarded. The search between the milestones is in flags (the notes, the three verses)
 * and VAR_WOODS_STEP (how far through the Fogwood's true path).
 */
export const QUEST = variable('fogbound-valley:VAR_FOGBOUND_QUEST');
export const Q = { SENT: 1, FOUND: 2, DUSK: 3, NOON: 4, AWAKE: 5, DONE: 6, REWARDED: 7 } as const;
export const CELESTIC = pv('VAR_CELESTIC_TOWN_STATE');
/** The Fogwood's true path: how many of its turns are taken (0–3; 4 for the clearing where Corwin waits). */
export const WOODS = variable('fogbound-valley:VAR_WOODS_STEP');
/** The verses copied from the Echo Hollow's carvings: each stone reads only with its verse. */
export const VERSE = { DUSK: f('FLAG_VERSE_DUSK'), NOON: f('FLAG_VERSE_NOON'), DAWN: f('FLAG_VERSE_DAWN') } as const;
/** Set once the dragon is settled: the calm music of the glade and the lake (their zones' `altMusic`). */
export const CALM = f('FLAG_VALLEY_CALM');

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
/** Decomp TIMEOFDAY_NIGHT: get_time_of_day's night and late night. */
export const NIGHT = 3;
/** Decomp BATTLE_RESULT_* (get_battle_result). */
export const BATTLE = { WON: 1, LOST: 2, DRAW: 3, CAUGHT: 4, FLED: 5, ENEMY_FLED: 6 } as const;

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

/** Plays a movement and waits for it. */
export function move(s: Script, who: number, name: string): void {
  s.applyMovement(who, mv(name));
  s.waitMovement();
}

/** A full-screen flash: to white quickly, then back (`behind`: what changes while the screen is white). */
export function flash(s: Script, behind?: (s: Script) => void): void {
  s.fadeScreen(2, 1, 0, 1);
  s.waitFadeScreen();
  behind?.(s);
  s.fadeScreen(8, 2, 1, 1);
  s.waitFadeScreen();
}

/** Ends the script: a lost battle's black out. */
export function blackOut(s: Script): void {
  s.blackOutFromBattle();
  s.releaseAll();
  s.end();
}

/** A quick fade to black and back (`behind`: what changes while the screen is dark). */
export function blink(s: Script, behind: (s: Script) => void): void {
  s.fadeScreen(6, 1, 0, 0);
  s.waitFadeScreen();
  behind(s);
  s.fadeScreen(6, 1, 1, 0);
  s.waitFadeScreen();
}

/**
 * A find: an item ball (`object`, hidden by `got` from then on) or a spot in the mist (a bg event: nothing more once
 * `got` is set). The item goes into the bag through the ROM's item script, its fanfare and lines.
 */
export function find(id: Id, what: ItemRef, count: number, got: Flag, object?: number) {
  return label(id, (s) => {
    s.lockAll();
    s.if(got, (s) => {
      s.releaseAll();
      s.end();
    });
    if (object === undefined) line(s, t('Text_FoundSomething'));
    s.opensinnohSetVarFromRecord(pv('VAR_0x8004'), what);
    s.setVarFromValue(pv('VAR_0x8005'), count);
    s.callCommonScript(label('platinum:CommonScript_AddItemQuantityNoLineFeed'));
    s.closeMessage();
    s.setFlag(got);
    if (object !== undefined) s.removeObject(object);
    s.releaseAll();
    s.end();
  });
}

/**
 * A trainer who spots the player (its record's `approach` script, `id`; `beaten` is its record's `defeatedFlag`): the
 * eyes-meet music, the "!" and the walk up (the approach task, waited on), its line, the battle, and once beaten its
 * flag, which keeps it from looking again. As the ROM's own trainers do (Battles_ApproachingTrainerSingles).
 */
export function trainerSpots(id: Id, who: Id, beaten: Flag, intro: Text) {
  const enemy = trainer(who);
  const walked = label(`${id}_Walked`);
  return [
    label(id, (s) => {
      s.lockAll();
      s.playTrainerEncounterBgm(enemy);
      s.startApproachingTrainerTask(0);
      s.goTo(walked);
    }),
    label(walked.id, (s) => {
      s.checkIsApproachingTrainerTaskDone(0, RESULT);
      s.if(eq(RESULT, 0), (s) => s.goTo(walked));
      say(s, intro);
      s.startTrainerBattle(enemy, 0);
      s.checkWonBattle(RESULT);
      s.if(eq(RESULT, 0), (s) => blackOut(s));
      s.setFlag(beaten);
      s.releaseAll();
      s.end();
    }),
  ];
}

/** A trainer met by talking (or after the battle its approach started: `beaten`, its record's `defeatedFlag`). */
export function trainerTalk(id: Id, who: Id, beaten: Flag, intro: Text, after: Text) {
  const enemy = trainer(who);
  return label(id, (s) => {
    s.lockAll();
    s.facePlayer();
    s.if(beaten, (s) => {
      say(s, after);
      s.releaseAll();
      s.end();
    });
    s.playTrainerEncounterBgm(enemy);
    say(s, intro);
    s.startTrainerBattle(enemy, 0);
    s.checkWonBattle(RESULT);
    s.if(eq(RESULT, 0), (s) => blackOut(s));
    s.setFlag(beaten);
    say(s, after);
    s.releaseAll();
    s.end();
  });
}

/** A person who says one line, or another once the mist has lifted (`after`). */
export function talk(id: Id, text: Text, after?: Text) {
  return label(id, (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    s.facePlayer();
    if (after) s.if(ge(QUEST, Q.DONE), (s) => say(s, after), (s) => say(s, text));
    else say(s, text);
    s.releaseAll();
    s.end();
  });
}

/** Once the dragon is settled the mist stays lifted on every visit (a zone's onTransition; a loaded save keeps its weather). */
export function clearOnceCalm(id: Id, more?: (s: Script) => void) {
  return label(id, (s) => {
    s.if(ge(QUEST, Q.DONE), (s) => s.scrCmd0c3());
    more?.(s);
    s.end();
  });
}
