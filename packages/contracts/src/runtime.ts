/**
 * Constructors the game composition (packages/game) and app use to wire the packages together
 * (contracts v0.4). The app is a composition root and may import packages/game directly. Implementations: packages/world and packages/render, packages/vm, packages/text.
 */
import type { ClockTime, DayPeriod, Id } from '@opensinnoh/core';
import type { SaveWrite } from './apps.ts';
import type { AudioHost } from './audio.ts';
import type { BattleResult, BattleSetup } from './battle.ts';
import type { BattleLogEntry } from './bridge.ts';
import type { FieldHost, ScriptRunner, ScriptView, SignpostKind } from './field.ts';
import type { RegistryTypes, AssetRef, Facing } from './records.ts';
import type { GameState } from './state.ts';
import type { FeaturesView } from './gyms.ts';
import type { InputFrame } from './ui.ts';

/** Assembled registries after pack loading, typed. */
export type Registries = { [K in keyof RegistryTypes]: ReadonlyMap<Id, RegistryTypes[K]> };

/** Script labels after pack loading (IR only in v0.1). */
export type Labels = ReadonlyMap<Id, { pack: string; commands: import('@opensinnoh/core').Command[] }>;

/** Reads pack files (glTF, PNG) by AssetRef. */
export interface AssetSource {
  get(ref: AssetRef): Promise<Blob>;
  /**
   * The packs whose files lie in the browser's storage, by pack id (0.121.0): a worker of the renderer reads them there
   * itself, and asks `get` for what it does not find and for the files of the other packs.
   */
  readonly stored?: Readonly<Record<string, StoredFiles>>;
}

/** Where a pack's files are in IndexedDB: each a Uint8Array at `[key, path]` of the object store `store`. */
export interface StoredFiles {
  database: string;
  store: string;
  key: string;
}

/** Logs unimplemented commands/behaviour once per key and counts them (coverage). */
export interface StubLog {
  stub(key: string, detail?: string): void;
}

export type Vec3 = [number, number, number];

/** 0.90.0. The screen fades with a shape (decomp FADE_TYPE_*): the side it opens from, or the middle row, a circle, a wedge from the top. */
export type FadeShape = 'top' | 'bottom' | 'left' | 'right' | 'middle' | 'circle' | 'wedge';

/** The screen's fade: `alpha` is the share of the way closed (1: nothing of the field shows). */
export interface FadeView {
  color: 'black' | 'white';
  alpha: number;
  /** 0.90.0. The colour closes over the view in this shape instead of all over it. */
  shape?: FadeShape;
  /** 0.90.0. The map changes under it: "reduce flashing" draws a white one black, for its softened white would show that. */
  mapChange?: true;
}

/** What the renderer draws of one character. Positions are world units; `prev` is the previous tick. */
export interface ActorView {
  localId: number;
  sprite: Id;
  cur: Vec3;
  prev: Vec3;
  facing: import('./records.ts').Facing;
  anim: 'stand' | 'walk' | 'run';
  /** The frame in the DS's 16-frame walk/run loop (0–15; world `sprite-anim.ts`); for a `pose`, ticks since its start. */
  animTick: number;
  visible: boolean;
  emote: boolean;
  /** 0.41.0. The emote is the '!!' (`NewGame.doubleExclamationSprite`). */
  emoteDouble?: true;
  /** One-shot pose (sprite animation `pose-<pose>[-<facing>]`), with `animTick` counting from its start. */
  pose?: string;
  /**
   * World units the sprite is drawn below `cur` (0.12.0; decomp MapObject_SetSpriteTerrainOffset, set when a
   * step ends and on spawn: mud 12, deep mud 14, deep snow 12, deeper snow 14, deepest snow 16). Absent = 0.
   */
  sink?: number;
  /**
   * 0.57.0. World units the sprite (and its emote) is drawn above `cur`, now and the previous tick (a flight: a
   * movement step's `altitude`, over the ground below). Its shadow stays at `cur`. Absent = 0.
   */
  altitude?: { cur: number; prev: number };
  /**
   * 0.90.0. World units the sprite (and its emote) is drawn from `cur`, now and the previous tick (decomp
   * MapObject_SetSpriteJumpOffset: a jump's arc, the warp panel's rise). `cur`, the shadow, the reflection and the camera
   * stay on the ground. Absent = none.
   */
  jump?: { cur: Vec3; prev: Vec3 };
  /**
   * The zone that lists this object as its own (0.17.1): its `ObjectState.zone`, or for a clone the zone
   * it copies (`ObjectEvent.cloneOf`). With `localId` and `sprite` it names one object across zone
   * connections, so the renderer can match a departed or preview object to the live one. Absent for the
   * player. A clone with `cloneLocalId` exposes that source id as `ActorView.localId`.
   */
  home?: Id;
  /**
   * The sprite's roll in degrees (0.27.28; decomp DistWorldMapObjectRotator bound to an object: the Distortion
   * World's turned objects). Absent = 0. The player's roll is `DistortionView.roll`.
   */
  roll?: number;
  /** 0.89.0. No shadow under it (decomp MAP_OBJ_STATUS_HIDE_SHADOW: a trainer still in disguise). */
  noShadow?: true;
  /** 0.143.0. Inside something solid (the cheat "walk through walls"): drawn over the scenery that would hide it. */
  onTop?: true;
  /** Black palette blend, 0–16, rounded in RGB555 (Giratina's field arrival). */
  paletteDarkness?: number;
  /**
   * 0.32.1. HGSS's emote bubble over the following Pokémon while it talks (World.followerBubble): frame `frame` of the
   * billboard `sprite`, `rise` world units above its resting place (EmoteBubbleEffect: up and back down as it appears).
   */
  bubble?: { sprite: Id; frame: number; rise: number };
  /**
   * 0.152.0. A script added this object `ticks` ago; absent once its arrival is over. `walk`: its first walk in one
   * direction, which began within a few ticks: `done` of its `ticks` ticks over `tiles` tiles are walked, and `behind` more
   * tiles are free to walk on the other way from where it was added. Without `walk` after a few ticks it stands there. The
   * object is where its script has it; a view bigger than the DS's 16×12 tiles may draw it on its way in from further out.
   */
  arrival?: { ticks: number; walk?: { dir: import('./records.ts').Facing; tiles: number; ticks: number; done: number; behind: number } };
}

/** A map prop playing an animation (or held at its end) at a tile: a door, as passed to `FieldHost.playDoor`, and since 0.153.0 what the player's way sets going. */
export interface DoorView {
  x: number;
  z: number;
  /**
   * A door's `open`/`close`, a PC's `pc-on`/`pc-off` (the PC prop at x,z boots up or shuts down); 0.153.0: an escalator's
   * steps (`escalator`), a muddy bike slope sliding under the wheels (`slope-bottom`, `slope-top`).
   */
  anim: 'open' | 'close' | 'pc-on' | 'pc-off' | 'escalator' | 'slope-bottom' | 'slope-top';
  /** Ticks since the animation started; the renderer clamps to the clip end. */
  tick: number;
  /** 0.153.0. It runs backwards (an escalator the player rides out of). */
  reverse?: true;
}

/**
 * One field effect instance (decomp FIELD_EFFECT_RENDERER_*). `key` is stable while it lives, so the
 * renderer can keep its object; `anim` names the effect's animation by use, `tick` counts from its start.
 */
export interface EffectView {
  key: number;
  effect: Id;
  cur: Vec3;
  prev: Vec3;
  anim?: string;
  tick: number;
  facing?: import('./records.ts').Facing;
  /** Fully resolved model pose; bypasses the ordinary effect offsets and facing. Degrees, X then Y then Z. */
  rotation?: Vec3;
  /** 0.37.0. A uniform scale (ov5_DrawFloorTexture's size: the Underground's floor marks and holes); absent = 1. */
  scale?: number;
  /** 0.152.0. It belongs to one of `FieldView.leaving`, by key: drawn only while they are. */
  leaver?: number;
}

/**
 * 0.29.0. Fly's cut-in and landing (decomp overlay006/hm_cut_in.c), and since 0.43.0 every other field move's HM cut-in
 * (sCutInTaskFuncs: no bird), 2D over the field in a 256×192 DS frame centred on
 * the view (the player at its centre), positions in DS px (sprite centres). `band` is the cut-in's window
 * (G2_SetWnd0Position: x1 ≤ x < x2, y1 ≤ y < y2; a band reaching x 0 and 255 spans the view): inside it the field is
 * hidden under `ui2d/field_cutin/pattern` while `pattern`, its rows aligned with the DS frame and repeating across. The
 * sprites (`ui2d/field_cutin/*`): the wind (animation `anim`; the pattern repeats every 256 px across the band), the
 * Pokémon's front picture (80×80), the player (`player_<gender>` animation `anim`, `tick` ticks in), the bird; each
 * scaled about its centre by `scale` and turned by `rotation` degrees. The world's fade covers these too.
 */
export interface FlySceneView {
  gender: 'male' | 'female';
  /** 0.136.0. The player is drawn in the HeartGold look (`HGSS_PLAYER_SPRITES`), not from `player_<gender>`. */
  hgssLook?: true;
  band: { x1: number; y1: number; x2: number; y2: number; pattern: boolean } | null;
  wind: { x: number; y: number; anim: number }[];
  mon: { species: Id; form: number; shiny: boolean; female: boolean; x: number; y: number } | null;
  player: { x: number; y: number; scale: number; rotation: number; anim: number; tick: number } | null;
  bird: { x: number; y: number; scale: number; rotation: number } | null;
}

export interface FieldView {
  /** 0.29.0. Fly's cut-in or landing while it runs (`World.fly`); 0.43.0 an HM cut-in too. */
  fly?: FlySceneView;
  /** 0.29.0. Added to the camera's distance (world units) while Fly or Teleport zooms (decomp ov5_021F0EB0). */
  cameraDistance?: number;
  /**
   * 0.87.0. Added to the camera's `fovY` (degrees) while it closes in at a door or an entrance and pulls back on the
   * map behind it (decomp ov5_021D4798, ov5_021D47DC). Absent: none.
   */
  cameraFov?: { cur: number; prev: number };
  /**
   * 0.41.0. A camera that replaces the zone's and its player-following target (the Vista Lighthouse binoculars,
   * decomp VistaLighthouseBinoculars_SetCamera): the camera record and its target in world units. Absent otherwise.
   */
  viewCamera?: { camera: import('./records.ts').Camera; target: Vec3 };
  /** 0.100.0. The weather's flat layer over the field (a forest's leaves) is off: a legendary Pokémon's cut-in (decomp EncounterEffect_Mythical). */
  weatherLayerOff?: true;
  zone: Id;
  matrix: Id;
  /**
   * Texture set, props and light for every chunk: the area of the zone of the last warp or map load. It
   * does not change when walking across zones (decomp: area data is loaded only in FieldMap_Init).
   */
  area: Id;
  /** Increments on every map load (warp or enter); the renderer rebuilds its scene when it changes. */
  loads: number;
  actors: ActorView[];
  storyScene?: import('./story-scenes.ts').StorySceneView;
  /** Camera target (the player, or the free camera), with the DS's delayed height. */
  camera: { cur: Vec3; prev: Vec3 };
  /**
   * Doors animating or held open (an `open` stays until its `close` ends). The door is the prop with
   * `animations.open` that overlaps the 3×1 hitbox x-1..x+1 of row z, searched in the 3×3 chunks around the
   * player (decomp DoorAnimation_FindDoorAndLoad; a prop may sit in a neighbouring chunk). A PC (`animations['pc-on']`) is listed the same way: `pc-on`
   * stays until its `pc-off` ends. Absent = every door at rest (closed).
   */
  doors?: DoorView[];
  /**
   * 0.31.0. A full-screen colour over the field (Sweet Scent's GX_RGB(31, 10, 23) at `alpha` 0–1, decomp ov5_021F013C's
   * BG2 blend). Absent: none.
   */
  tint?: { color: [number, number, number]; alpha: number };
  /**
   * 0.71.0. The poison's effect on the 3D field (decomp Field_DoPoisonEffect, ov5_021EF5A8): bands of 10 DS lines shift
   * sideways by this many DS pixels, every other one the other way. Absent: none.
   */
  wobble?: number;
  /** The drawn weather (`GameState.weather`; a `weathers` record): particles, fog and light. */
  weather: Id;
  /**
   * The dark-map circle (DS px radius around the player; decomp DARK_FLASH), or null when the field is not dark.
   * `opening` (0.87.0): Flash widens it from `radius` (0) to the whole view (1).
   */
  darkness: { radius: number; opening?: { cur: number; prev: number } } | null;
  /**
   * 0.34.4. The thunderstorm's lightning flash (decomp weather task 17: the BG brightness / 100 as EVA of 16), 0..1.
   * Absent: no flash now.
   */
  lightning?: number;
  /** Field effects alive now (grass, footprints, splashes, the surf blob, …), oldest first. */
  effects: EffectView[];
  /** Camera offset from its target in world units (`FieldHost.moveCamera`); [0, 0, 0] by default. */
  cameraOffset: Vec3;
  /**
   * The Pokémon Center healing machine while it runs (`FieldHost.healAnimation`, 0.11.0): `balls` placed
   * so far (1–6; `NewGame.healMachine` names the props), `flash` once the final animation plays. Absent
   * otherwise.
   */
  healMachine?: { balls: number; flash: boolean; /** The one-shots' frame (the balls' `flash` and the Pokémon Center screen's; 0.34.1 also at the Pokémon Center); absent before they start. */ frame?: number };
  /**
   * The elevator lights while they play (`FieldHost.elevator`; decomp FieldTask_PlayElevatorAnimation): the
   * prop with `animations['elevator-up' | 'elevator-down']` plays that clip at frame `tick % clip ticks`
   * (`tick` counts from the animation's start, over every loop). Absent = the lights at rest.
   */
  elevatorLights?: { direction: 'up' | 'down'; tick: number };
  /**
   * The platform lift of this zone (0.12.0; decomp PlatformLift_DynamicMapFeaturesInit and the lift task):
   * the lift prop drawn at `position` (world units), instead of where the chunk places it. Absent in a zone
   * without a lift.
   */
  platformLift?: { prop: Id; position: Vec3 };
  /**
   * The map's dynamic features (0.27.0; `gyms.ts`): models they place themselves (the Eterna Gym clock hands)
   * and their fog, which replaces the weather's (Hearthome Gym's FogManager). Absent without a feature. Their
   * animated pieces (bags, tyre stacks, fountains, the clue) are ordinary `effects`.
   */
  features?: FeaturesView;
  /**
   * Props the world draws itself instead of the chunks (0.27.11; `NewGame.boat`: the Canalave ship and its two
   * bridges), at their placements unless a boat trip moves or poses them. Absent where no chunk places them. 0.31.0: the
   * honey trees (`NewGame.specialEncounters.honeyTrees.prop`), a shaking one with its `shake-<n>` clip.
   */
  props?: import('./gyms.ts').FeatureModelView[];
  /** A Distortion World room (0.27.18; `distortion.ts`): the floors drawn and the player's orientation. Absent elsewhere. */
  distortion?: import('./distortion.ts').DistortionView;
  /** Standalone ship scene; replaces the field and its fade while present. */
  shipScene?: import('./boat.ts').ShipSceneView;
  /**
   * The clock now (0.17.0; read from `CreateWorld`'s `clock`): seconds since midnight, which pick the area
   * light template (decomp AreaLightManager, `Light.schedule`), and its period (decomp GetTimeOfDay: the
   * object shadows' alpha and size; the zone BGM's day/night variant).
   */
  clock: { seconds: number; period: DayPeriod };
  /**
   * The objects the latest zone connection deleted (0.17.1), as they were then, and that connection's
   * number (counting up per world). Presentation only: a view taller or wider than the DS's 16×12 tiles
   * sees the DS delete objects off its screen, so the renderer keeps those on screen drawn, frozen, until
   * they leave it. Absent after a map load until the next connection.
   */
  departed?: { crossing: number; actors: ActorView[] };
  /**
   * 0.152.0. Objects a script removed in front of an open screen, each with a number of its own (counting up per world):
   * they walk on the way they went while they can, and `fade` falls from 1 to 0 before they have to stop. Presentation
   * only: they are gone for the player, scripts and saves. The DS removes people just outside its 16×12 tiles; a bigger
   * view that saw one there draws them until they are off the screen, and nobody else. Absent when there are none.
   */
  leaving?: { key: number; actor: ActorView; fade: number }[];
  /**
   * Objects of the other zones in this matrix's cells (`Matrix.zones`) near the player (0.17.1) that a zone connection into their
   * zone would spawn now, standing on their event tile, with the flags as they are now. Clones are left
   * out (their object is live, or previewed in its own zone), and so are objects whose sprite a var names
   * (the zone's onTransition sets it). Presentation only, never interactive: the renderer draws them so
   * that objects the DS spawns at a crossing are on a big screen already.
   */
  previews: ActorView[];
}

/**
 * 0.28.4. How `World.enter` comes to the map: `arrival` (a new game, a warp, a map change: the full map load order in
 * field.ts) or `load` (a loaded save, decomp FieldTask_LoadSavedGameMap: no onTransition, the saved map-local flags,
 * weather, map features and objects kept).
 */
export type MapEntry = 'arrival' | 'load';

export interface World extends FieldHost {
  /** Read-only view for the renderer. Built on each call: the tick loop reads `loads` instead. */
  view(): FieldView;
  /** 0.69.2. The view's `loads`. */
  readonly loads: number;
  /**
   * Map load for state.player, following the load order in field.ts for an arrival or a loaded save. `newcomers` (0.135.0,
   * a loaded save only): local ids of the map's people a mod brought since the save. Those the save does not have come
   * from their events, unless their flag hides them.
   */
  enter(entry: MapEntry, newcomers?: ReadonlySet<number>): void;
  /**
   * 0.114.0. Tick step 2 (called when no script runs), before any button is read: the zone's frame scripts, trainer sight and
   * what the step that just ended sets off (field.ts). True when one of them took the tick: nothing else is to start.
   */
  checkStep(): boolean;
  /** 0.114.0. Tick step 2, when `checkStep` was false: what A or a held direction starts. True when something did. */
  checkInput(input: InputFrame): boolean;
  /** 0.119.0. The start menu or an item took the field: the player's walk or ride ends there, as `checkStep` and `checkInput` end it. */
  stopMoving(): void;
  /**
   * 0.114.0. The next `checkStep` has something to look at: a step or a turn that ended, or a frame script whose variable is
   * set. A save made now would lose the step's events, or stand in the middle of a scene.
   */
  eventDue(): boolean;
  /** Tick step 4. */
  step(input: InputFrame): void;
  /**
   * 0.153.0 (0.83.0 as `stepSavePose`). A tick of what goes on behind an open app while the field waits: the player's saving pose
   * under the start menu, and in the Underground, whose boxes and traps stand over the field, its smoke and sparks.
   */
  stepUnderApp(): void;
  /**
   * 0.34.4. One game tick of the weather tasks' sound and lightning (decomp ov5_021D5EB8.c), on every tick the game counts:
   * `field` is false while a battle or a menu app replaces the field map (FieldMap_Exit stops the weather's loop; the
   * field's return starts its weather at full). Sound only: it changes no game state.
   */
  weatherTick(field: boolean): void;
  /**
   * 0.28.2. The player's CONTINUE from the title (decomp FieldTask_LoadSavedGameMap's RoamingPokemon_RandomizeAllLocations):
   * every active roamer moves to a random route. Only the title's CONTINUE calls it (`Game.onContinue`), never a plain
   * load, so a replay's save round trip gives back the saved state.
   */
  continued(): void;
  /**
   * No step, warp, fade or script movement in progress, and the player is not on a tile that forces
   * movement (ice, bike slopes and ramps; decomp PLAYER_MOVE_STATE_MOVING). Gates the start menu and saving.
   */
  idle(): boolean;
  /**
   * 0.49.2. A count of the steps that moved the field on (each sets the actors' and camera's previous positions).
   * A game tick that leaves it unchanged (a menu or app over the field, fishing) left the field still: the view
   * draws it at its last tick, not between two stale ticks.
   */
  steps(): number;
  fadeState(): FadeView | null;
  /** 0.90.0. A map has loaded under the closed screen and waits for the last one's music to fade out (`mapLoaded` follows). */
  arriving(): boolean;
  /** CanUseFishingRod: surfable facing tile, and no elevated bridge. */
  fishingCheck(): 'fish' | 'generic' | null;
  /** FieldTask_Fishing, rod 0/1/2; blocks input and saving until finished. */
  fish(rod: 0 | 1 | 2): void;
  /**
   * Decomp CanUseBicycle (0.20.0; the registered Bicycle on Select): null when the player can get on or
   * off here, else ITEM_USE_CANNOT_USE_WITH_PARTNER (`partner`), ITEM_USE_CANNOT_DISMOUNT (`dismount`:
   * the forced-biking gate, Cycling Road, an elevated bike bridge) or ITEM_USE_CANNOT_USE_GENERIC
   * (`generic`: very tall grass or mud, a zone without bikes, surfing).
   */
  bicycleCheck(): 'partner' | 'dismount' | 'generic' | null;
  /**
   * 0.29.1. The gate's binoculars while they run (`FieldHost.greatMarshLookout`): the Pokémon in the screen's centre
   * (an 80×80 front picture, frame 0, at DS 128, 96) and the circle fade (0 closed … 1 open; null: none), which the
   * app draws over the field; null while they are not in use.
   */
  lookoutView(): { pokemon: { species: Id; female: boolean } | null; iris: number | null } | null;
  /**
   * 0.29.0. Fly (decomp FieldMoves_FlyTask, FieldTask_MapChangeFly): the cut-in with the party Pokémon in `slot`, the
   * map change to `dest` facing down (a warp's game data, on foot), FieldSystem_SetFlyFlags (the Safari Game ends,
   * every roamer scatters), the landing. `FieldView.fly` draws it. Blocks input and saving until `flyDone()`.
   */
  fly(slot: number, dest: { zone: Id; x: number; z: number }): void;
  flyDone(): boolean;
  /** 0.29.0. `FieldView.fly` without the rest of the view (the app's overlay draws it every frame). */
  flyScene(): FlySceneView | null;
  /**
   * 0.29.0. Teleport (decomp FieldMoves_TeleportTask, FieldWarp_TeleportFadeOut and FieldWarp_FadeIn): the HM cut-in,
   * the warp-out spin and fade to black, the map change to `dest` facing down (as Fly's, FieldSystem_SetTeleportFlags),
   * the warp-in. Blocks input and saving until `teleportDone()`.
   * 0.32.1: `dig` is Dig (FieldMoves_DigTask, FieldWarp_DigFadeOut: the same states) to the exit location with its
   * facing, and FieldSystem_SetEscapeFlags (only the Safari Game ends) instead of the teleport flags.
   * 0.71.0: `slot` null is the Escape Rope (FieldWarp_EscapeRopeFadeOut: Dig without the cut-in; `kind` is `dig`).
   */
  teleport(slot: number | null, dest: { zone: Id; x: number; z: number; facing?: Facing }, kind?: 'teleport' | 'dig'): void;
  teleportDone(): boolean;
  /**
   * 0.31.0. CanUsePokeRadar's tile test (the bag and Y check the partner and the bike first): the player stands in tall
   * grass (TileBehavior_IsTallGrass), else ITEM_USE_CANNOT_USE_GENERIC (`generic`).
   */
  pokeRadarCheck(): 'generic' | null;
  /**
   * 0.31.0. The Poké Radar (decomp RefreshRadarChain): below a full battery its low-battery script; else the battery
   * empties, the patches are drawn around the player (none: the quiet-grass script), they shake and SEQ_KUSAGASA plays.
   * Blocks input and saving while it runs.
   */
  pokeRadar(): void;
  /** 0.31.0. The live Poké Radar chain (the Pokétch's Trainer Counter): its species and count, or null when none runs. */
  radarChain(): { species: Id; count: number } | null;
  /**
   * 0.96.0. Whether the panel touch is on the running Pokétch (decomp PoketchSystem_IsTapped), each field tick: a player who
   * stands still looks at it (`NewGame.playerPoketchSprite`). Drawn only.
   */
  touchPoketch(on: boolean): void;
  /**
   * 0.31.0. The chain's live patches for replays (`until radar`): each tile and whether it keeps the chain (a player
   * reads that from the shake), and the count. Null without a chain.
   */
  radarPatches(): { count: number; patches: { x: number; z: number; continues: boolean }[] } | null;
  /**
   * 0.31.0. Sweet Scent from the party (`slot`: decomp ov5_021F101C, the HM cut-in first) or Honey from the bag (null:
   * ov5_021F0488): the pink scent fades in, then a wild encounter on an encounter tile (WildEncounters_TrySweetScentEncounter),
   * else the scent fades and COMMON_SCRIPTS 28 runs; in weather that stops it, COMMON_SCRIPTS 29. Blocks input and saving.
   */
  sweetScent(slot: number | null): void;
  /**
   * 0.33.0. CanUseExplorerKit's field test (decomp item_use_functions.c): a main-matrix zone that is not a Mystery
   * Zone, off Cycling Road, no Safari Game, not surfing, not on a bridge or a tile that forbids it, no object event on
   * the player's tile; else `generic`. The bag checks the partner first.
   */
  explorerKitCheck(): 'generic' | null;
  /**
   * 0.33.0. Into the Underground (decomp FieldTask_MapChangeToUnderground, MapChangeUndergroundContext_New): the
   * surface tile is kept as the special location, the BGM fades, the map changes to the Underground tile under the
   * player's chunk, facing down. Blocks input and saving until it is done. No DS Wireless prompt or forced save (no
   * wireless here; docs/decisions.md). 0.45.0: with the jump into the hole and the fall (`undergroundTransition`).
   */
  enterUnderground(): void;
  /**
   * 0.33.0. Back up (decomp FieldTask_MapChangeFromUnderground): to the special location, facing down. 0.45.0: with the
   * rise and the jump out of the hole (`undergroundTransition`).
   */
  exitUnderground(): void;
  /**
   * 0.33.0. What the Underground's field asks the game to open, taken once (an A press at a mining spot or a vendor,
   * X): the game opens the app and, when it closes, calls `undergroundAppDone`. Null when nothing waits.
   */
  undergroundRequest(): import('./underground.ts').UndergroundRequest | null;
  undergroundAppDone(result: import('./apps.ts').AppResult): void;
  /** 0.33.0. The tile ahead in the Underground for a burial (`AppHost.undergroundAhead`); null off the Underground. */
  undergroundAhead(): { x: number; z: number; secretBase: boolean; object: boolean; wall: boolean } | null;
  /** 0.33.0. In the Underground: its top screen, drawn as a card over the field (`UndergroundFieldView`); null elsewhere. */
  undergroundView(): import('./underground.ts').UndergroundFieldView | null;
  /** 0.33.0. The visit's mining generator (`AppHost.undergroundMiningRand`); null off the Underground. */
  undergroundMiningRand(): import('@opensinnoh/core').Rand32 | null;
  /** 0.37.0. The decoration's field view (`AppHost.undergroundDecoration`); null ends it. */
  undergroundDecoration(view: import('./underground.ts').UndergroundDecorationView | null): void;
  /** 0.45.0. The rock trap's shadow (`AppHost.undergroundTrapShadow`); null ends it. */
  undergroundTrapShadow(size: number | null): void;
  /** 0.153.0. The Digger Drill is through the wall (`AppHost.undergroundCavern`). */
  undergroundCavern(): void;
  /** 0.45.0. The way down or up while it is drawn (`UndergroundTransitionView`); null otherwise. */
  undergroundTransition(): import('./underground.ts').UndergroundTransitionView | null;
  /** 0.37.0. Where the player is in the Underground (`AppHost.undergroundPlace`). */
  undergroundPlace(): 'corridor' | 'open' | 'closed' | null;
  /**
   * 0.32.1. Talking to the following Pokémon (OpenSinnoh's follower talk; HGSS scr_seq_0163 FollowMonFacePlayer): when
   * the idle player faces the party follower, it turns to face the player and this returns its facing and the
   * `sourceIndex` of the tile behaviour under it; else null and nothing changes.
   */
  talkToFollower(): { facing: Facing; behavior: number } | null;
  /**
   * 0.32.1. HGSS FollowMonMovement_ApplyOffset/_ApplyFacing while it talks: the follower drawn `dx`, `dy`, `dz` world
   * units from its tile and turned to `facing`; null puts it back (the facing it had when the talk began).
   */
  followerTalkPose(pose: { dx: number; dy: number; dz: number; facing: Facing } | null): void;
  /** 0.32.1. The emote bubble over the follower (`ActorView.bubble`), or null. */
  followerBubble(bubble: { sprite: Id; frame: number; rise: number } | null): void;
}

export type CreateWorld = (deps: {
  /** The game's deterministic sound system (0.27.24; required), shared with the VM and menus. */
  audio: AudioHost;
  /** Map BGM is selected before arrival door/escalator cues (0.27.24). 0.90.0: once the last map's music has faded out, as the picture opens. */
  mapLoaded?: (zone: Id, loads: number) => void;
  registries: Registries;
  state: GameState;
  scripts: ScriptRunner;
  log: StubLog;
  /** Appends to the game's battle log. */
  battleLog: (entry: Omit<BattleLogEntry, 'tick'>) => void;
  /** The game's battle mode behind `FieldHost.startBattle` / `battleDone` / `blackOut`. */
  battles: { start(setup: BattleSetup): void; done(): BattleResult | null; blackOut(): void };
  /**
   * The game clock (0.17.0; the DS RTC): the device's local date and time in play, frozen in replays and
   * tests. Wild encounters and the area lights read it (decomp GetTimeOfDay, GetSecondsSinceMidnight);
   * yearly weathers read the saved clock (`GameState.gameTime`). Replaces 0.12's `date()`.
   */
  clock: () => ClockTime;
  /** 0.27.12. The following Pokémon option (`DeviceOptions.followers`): true while on. Absent: on. */
  followers?: () => boolean;
  /** 0.27.21. Animate the idle party follower in place. Absent: still. */
  followerWalkInPlace?: () => boolean;
  /** 0.32.1. Auto-run (`DeviceOptions.autoRun`): with the Running Shoes, run unless B is held. Absent: off (the DS). */
  autoRun?: () => boolean;
  /** 0.32.1. The HGSS look (`DeviceOptions.character` 1): HGSS_PLAYER_SPRITES where the packs have them. Absent: off. */
  hgssCharacter?: () => boolean;
  /** 0.154.0. HMs without teaching them (`DeviceOptions.fieldHms`): water and waterfalls answer to `fieldMoveStandIns` too. Absent: off (the DS). */
  fieldHms?: () => boolean;
  /**
   * 0.95.0. A step the player took, after the game's own step events and before the wild encounter roll (`moments` records):
   * true when it started a mod's script, which ends the step's events. Absent: none.
   */
  stepMoment?: () => boolean;
}) => World;

export type CreateScriptRunner = (deps: {
  registries: Registries;
  labels: Labels;
  state: GameState;
  /** Called lazily: the world is constructed after the runner. */
  field: () => FieldHost;
  /** Next value of the game's seeded PRNG: an unsigned 32-bit integer. */
  rng: () => number;
  /**
   * Field message print delay in frames per character (decomp Options_TextFrameDelay: slow 8, mid 4,
   * fast 1). A device option, not game state: read when each message starts.
   */
  textSpeed: () => number;
  /** 0.154.0. `CreateWorld`'s: `find_party_slot_with_move` finds who stands in for an HM nobody was taught. Absent: off (the DS). */
  fieldHms?: () => boolean;
  /** 0.157.0. The level no Pokémon grows past (`levelCap`, with the option on), which the Day Care keeps to. Absent: none (the DS). */
  levelCap?: () => number | undefined;
  log: StubLog;
  /** Appends to the game's battle log (battle stubs report each stubbed battle here; the game sets `tick`). */
  battleLog: (entry: Omit<BattleLogEntry, 'tick'>) => void;
  /** The game's sound system (0.18.0): the music, sound effect, fanfare and cry ops, and their waits. */
  audio: AudioHost;
  /** The game clock (0.17.0; `CreateWorld`'s): ops that read the RTC directly (`get_day_of_week`). */
  clock: () => ClockTime;
  /**
   * 0.34.0. The save as scripts reach it (decomp SaveData, FieldSystem_Save; `check_save_type`, `try_save_game`, the
   * frontier's FrontierScrCmd_72): whether this adventure has a save to overwrite (it was loaded or saved), writing
   * the save now (also mid-script), and the soft reset after it (decomp OS_ResetSystem, the Battle
   * Tower's REST: the game stops, the title's CONTINUE loads the save). Absent in hosts without saves (tests): those ops throw.
   */
  saves?: ScriptSaves;
}) => ScriptRunner;

/** 0.34.0. `CreateScriptRunner` deps `saves`. */
export interface ScriptSaves {
  exists(): boolean;
  /** False: refused. 0.115.0: the write to wait for (`failed`: not saved), or true when it is written at once. */
  write(): boolean | SaveWrite;
  reset(): void;
  /**
   * 0.140.0. A Battle Frontier challenge as it stands: the place the player goes on from when the game stops now. `run` is
   * live, so it is read before this returns. Null: from here on it is the save.
   */
  keep?(run: import('./frontier.ts').FrontierRun | null): void;
}

/** Renderer for the main surface. `alpha` interpolates between the last two ticks. */
export interface FieldRenderer {
  /**
   * 0.49.3. `repeat`: no tick has run since the last call and the canvas was not resized, so the renderer may leave the
   * last picture up when this one would be the same. Rendering still never moves simulation time.
   */
  render(alpha: number, repeat?: boolean): void;
  /**
   * 0.37.0. The map tile under a point of the canvas (CSS px from its top-left; ov5_GetPositionFromTouchCoordinates: the
   * ground plane under the camera), or null off the map or before the map has loaded.
   */
  tileAt?(x: number, y: number): { x: number; z: number } | null;
  /** 0.37.0. Where a tile's centre on the ground is drawn (CSS px from the canvas' top-left; NNS_G3dWorldPosToScrPos). */
  screenOf?(x: number, z: number): { x: number; y: number } | null;
  /** True while map geometry, textures or sprites for the current view are still loading. */
  loading(): boolean;
  /**
   * `width`/`height` in CSS px. `scale` (0.24.1) is CSS px per DS px, the player's zoom: the view shows
   * `width / scale × height / scale` DS px around the DS camera's target. Omitted, the DS view just fits.
   */
  resize(width: number, height: number, pixelRatio: number, scale?: number): void;
  dispose(): void;
}

export type MountFieldRenderer = (
  canvas: HTMLCanvasElement,
  /**
   * `log` takes the renderer's stubs (things it does not draw yet). `everyLook` (0.120.0): the visual styles are changed
   * back and forth on this picture, so what one of them needs stays ready while another is drawn.
   */
  deps: { world: Pick<World, 'view' | 'fadeState'>; registries: Registries; state: GameState; assets: AssetSource; log: StubLog; everyLook?: boolean },
) => Promise<FieldRenderer>;

/**
 * A window frame image drawn as a nine-slice (0.20.0; a `Ui2dSheet` with `nineSlice`): the insets in px
 * (left, top, right, bottom); the edges and the centre repeat.
 */
export interface NineSliceArt {
  image: CanvasImageSource;
  width: number;
  height: number;
  slice: [number, number, number, number];
}

/**
 * The ROM's window frames for the field boxes (0.20.0): `message` is the message box frame the FRAME option
 * picks (decomp Window_DrawMessageBoxWithScrollCursor, `windows/message_box_NN`), `window` the standard
 * field frame of menus and the yes/no box (Window_DrawStandardFrame, `windows/standard_field`). Absent
 * when the base pack has no frames (the fixture): original drawn borders. `ink` (0.73.0): the cursors' and
 * the waiting arrow's colour on frames that are not light (the Underground's), else dark. `signs` (0.74.0): the
 * signposts' boards (`signpost/<kind>`), each with the message font in its text colours. `arrow` (0.77.0): the message box's
 * waiting arrow in the frame's colours (`windows/scroll_cursor`). `dial` (0.83.0): the waiting dial (`windows/wait_dial`).
 */
export interface OverlayFrames {
  message: NineSliceArt;
  window: NineSliceArt;
  ink?: string;
  signs?: Partial<Record<SignpostKind, SignArt>>;
  arrow?: ArrowArt;
  dial?: ArrowArt;
}

/** 0.77.0. The waiting arrow's three pictures, by `ScriptView.message.arrow`; the dial's eight, by `ScriptView.savingIcon`. */
export interface ArrowArt {
  image: CanvasImageSource;
  cells: readonly { x: number; y: number; w: number; h: number; ox: number; oy: number }[];
}

/** A signpost's board; `pictures`: the ones a map or arrow sign has at its left, by `signpost.picture`. */
export interface SignArt {
  board: NineSliceArt;
  font: LoadedFont;
  /** 0.77.0. */
  arrow?: ArrowArt;
  pictures?: { image: CanvasImageSource; cells: readonly { x: number; y: number; w: number; h: number }[] };
}

/**
 * Draws the VM's message/yes-no boxes onto a 2D canvas over the field (packages/text). `scale` is whole
 * device pixels per DS pixel. The message box is 256 DS px wide, centred horizontally at the bottom
 * of the canvas (as on the top screen); the yes/no box sits above its right end.
 * `unown` (0.41.0): the font of a message with `font: 'unown'` (`NewGame.unownFont`).
 */
export type DrawScriptOverlay = (ctx: CanvasRenderingContext2D, view: ScriptView, font: LoadedFont, scale: number, frames?: OverlayFrames, unown?: LoadedFont) => void;

/** 0.158.0. A font in one colour: the picture of a glyph, by its index, at (x, y) in an image. */
export type GlyphPictures = (index: number) => { image: CanvasImageSource; x: number; y: number };

export interface LoadedFont {
  /** 0.158.0 (before: an atlas). The glyphs in the window's colour N (`{color N}`, 1 to `TEXT_COLORS`; 0 is its own ink), letters with their shadow. */
  ink: (color: number) => GlyphPictures;
  cellWidth: number;
  cellHeight: number;
  glyph: Map<string, { index: number; width: number }>;
  /** 0.150.0. A message font's: the game's font for menus and windows where that is another one (`NewGame.menuFont`). */
  menu?: LoadedFont;
}
