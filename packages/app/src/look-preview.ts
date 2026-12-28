/**
 * What Rowan shows while he asks how the game should look (title/look-questions.ts): a corner of Twinleaf Town with a few
 * people and Pokémon about, drawn live by the field's own renderer on the field's canvas, and the party page of a small
 * team. It is a world of its own beside the game's: its state is a copy, it makes no sound and nothing of it is kept.
 *
 * The place: the first town, so nothing is given away, with houses whose windows light up, trees, a pond and open ground
 * for shadows in one view. Its time goes from late afternoon to evening and back, as the styles differ most in the last
 * sun and by lamplight.
 */
import { baseNs, DEFAULT_DEVICE_OPTIONS, LOCALID_PLAYER, type AppHost, type AssetSource, type CreateApp, type CreateScriptRunner, type CreateWorld, type InputFrame, type MountFieldRenderer, type Movement, type ObjectEvent, type PartyView, type Vec3, type Zone } from '@opensinnoh/contracts';
import type { ClockTime, Id } from '@opensinnoh/core';
import { applySetupLine, SoundSystem, type Game } from '@opensinnoh/game';
import { reducedMotion } from '@opensinnoh/render/motion';
import { PREVIEW_ZONE } from './title/look-questions.ts';

export interface LookPreview {
  /** The party page as the menus have it (packages/menus party). */
  readonly party: PartyView;
  /** One 30 Hz tick of the place. */
  tick(): void;
  /** Its time stands still by day or by night, or goes on from the afternoon (null). */
  hold(time: 'day' | 'night' | null): void;
  render(alpha: number): void;
  /** `covered`: how much of the view's foot lies under Rowan's box, in DS px. */
  resize(width: number, height: number, pixelRatio: number, scale: number, covered: number): void;
  loading(): boolean;
  dispose(): void;
}

/** The engine's parts, as boot.ts puts them together. */
export interface PreviewParts {
  createWorld: CreateWorld;
  createScriptRunner: CreateScriptRunner;
  createApp: CreateApp;
  mountFieldRenderer: MountFieldRenderer;
}

const NO_INPUT: InputFrame = { held: [], pressed: [], touch: null };
/** The tile the camera looks at; nobody stands there. */
const AT = { x: 113, z: 889 };
/** How far the pond reaches below that tile on the screen, and how far up the houses' windows are, in DS px. */
const POND_REACH = 84;
const WINDOWS_REACH = 72;

/** Movement types: look around, walk about, walk about west and east, back and forth. */
const LOOK_AROUND = 2;
const WANDER = 3;
const WANDER_WEST_EAST = 5;
const BACK_AND_FORTH = 20;
const person = (localId: number, sprite: string, x: number, z: number, movementType: number, facing: ObjectEvent['facing'], range: [number, number]) => ({ localId, sprite, x, z, movementType, facing, range: { x: range[0], z: range[1] } });
const PEOPLE = [
  person(1, 'OBJ_EVENT_GFX_PARASOL_LADY', 108, 888, BACK_AND_FORTH, 'right', [9, 0]),
  person(2, 'OBJ_EVENT_GFX_PSYDUCK', 110, 889, LOOK_AROUND, 'down', [0, 0]),
  person(3, 'OBJ_EVENT_GFX_PACHIRISU', 117, 887, WANDER_WEST_EAST, 'left', [2, 0]),
  person(4, 'OBJ_EVENT_GFX_YOUNGSTER', 111, 882, WANDER, 'down', [1, 2]),
];

/** The sample team, as a young adventure has it: one of them holds something, one is hurt. */
const TEAM: [species: string, level: number, hurt: number][] = [
  ['SPECIES_PIKACHU', 12, 0],
  ['SPECIES_STARLY', 9, 0.6],
  ['SPECIES_SHINX', 8, 0],
];

/** The day in the place (hours): the evening's windows are lit while CINEMATIC's clouds still show in the pond, gone at night; the ticks it stays in the afternoon, where the styles differ most, and in the evening, and takes between them. */
const AFTERNOON = 17.4;
const EVENING = 19.7;
const STAY = { afternoon: 240, evening: 150 };
const PASS = 150;

/** The hour at a tick: afternoon, evening, and back. */
export function hourAt(tick: number): number {
  const dusk = STAY.afternoon + PASS;
  const t = tick % (dusk + STAY.evening + PASS);
  const late = t < dusk ? Math.max(0, t - STAY.afternoon) / PASS : 1 - Math.max(0, t - dusk - STAY.evening) / PASS;
  return AFTERNOON + (EVENING - AFTERNOON) * late * late * (3 - 2 * late);
}

export async function createLookPreview(game: Game, assets: AssetSource, canvas: HTMLCanvasElement, parts: PreviewParts): Promise<LookPreview> {
  const ns = baseNs(game.registries);
  const id = (name: string): Id => `${ns}:${name}`;
  const { log } = game;
  const zone = game.registries.zones.get(id(PREVIEW_ZONE))!;
  const objects = PEOPLE.map((p): ObjectEvent => ({ ...p, sprite: id(p.sprite), trainerType: 0, data: [0, 0, 0], y: 0 }));
  const signs = zone.events.objects.filter((o) => o.movementType === 0);
  const place: Zone = { ...zone, mapScripts: { onFrame: [] }, events: { ...zone.events, objects: [...signs.map((o, i) => ({ ...o, localId: 20 + i })), ...objects] } };
  const hide: Movement = { id: 'preview:hide' as Id, steps: [{ op: 'set_invisible', count: 1 }] };
  const registries = { ...game.registries, zones: new Map(game.registries.zones).set(zone.id, place), movements: new Map(game.registries.movements).set(hide.id, hide) };

  const { state } = game.snapshot();
  const set = (line: Parameters<typeof applySetupLine>[1]) => {
    const failure = applySetupLine(state, line, registries);
    if (failure) throw new Error(`look preview: ${failure}`);
  };
  set({ type: 'warp', zone: zone.id, ...AT });
  state.party = [];
  TEAM.forEach(([species, level], slot) => set({ type: 'party', slot, species: id(species), level, moves: [] }));
  TEAM.forEach(([, , hurt], slot) => {
    const mon = state.party[slot]!;
    mon.hp = Math.max(1, Math.round(mon.hp * (1 - hurt)));
  });

  let ticks = 0;
  let held: 'day' | 'night' | null = null;
  const calm = reducedMotion();
  const clock = (): ClockTime => {
    const seconds = Math.floor((held === 'night' ? EVENING : held || calm.matches ? AFTERNOON : hourAt(ticks)) * 3600);
    return { date: '2009-04-12', hour: Math.floor(seconds / 3600), minute: Math.floor(seconds / 60) % 60, second: seconds % 60 };
  };
  const sound = new SoundSystem({ registries, log, hour: () => clock().hour, field: () => ({ surfing: false, cycling: false, radar: false }), flag: () => false, output: null });
  const battleLog = () => {};
  const scripts = parts.createScriptRunner({ registries, labels: new Map(), state, field: () => world, rng: () => 0, textSpeed: () => 1, log, battleLog, clock, audio: sound });
  const none = () => {
    throw new Error('look preview: only looked at');
  };
  const world = parts.createWorld({ audio: sound, registries, state, scripts, log, battleLog, battles: { start: none, done: () => null, blackOut: none }, clock, followers: () => false });
  world.enter('arrival');
  world.applyMovement(LOCALID_PLAYER, hide.id);
  const tick = () => {
    ticks++;
    world.step(NO_INPUT);
  };
  tick();

  const pitch = (Math.abs(registries.cameras.get(zone.camera)!.angle[0]) * Math.PI) / 180;
  /** The camera stands this far south of its tile (world units), so that the pond is clear of Rowan's box. */
  let south = 0;
  // The menus' fade is Rowan's own; the map's as it is entered is left out.
  const view = () => ({ ...world.view(), cameraOffset: [0, 0, south] as Vec3 });
  const renderer = await parts.mountFieldRenderer(canvas, { world: { view, fadeState: () => null }, registries, state, assets, log, everyLook: true });
  // Only looked at: nothing on the page is pressed.
  const host: AppHost = { options: () => DEFAULT_DEVICE_OPTIONS, setOption: none, save: none, fieldMoveCheck: () => null, useFieldMove: none, fieldItemCheck: () => null, useFieldItem: none, clock };
  const page = parts.createApp({ app: 'party', mode: 'select' }, { registries, state, log, host }).view() as PartyView;
  // Rowan's own words and choice stand where the page would ask for a Pokémon.
  const party: PartyView = { ...page, prompt: '', cancel: '' };
  return {
    party,
    tick,
    hold(time) {
      held = time;
      ticks = 0;
      world.step(NO_INPUT);
    },
    render: (alpha) => renderer.render(alpha),
    resize(width, height, pixelRatio, scale, covered) {
      const half = height / scale / 2;
      const up = Math.max(0, Math.min(POND_REACH - (half - covered), half - WINDOWS_REACH));
      south = up / Math.sin(pitch);
      renderer.resize(width, height, pixelRatio, scale);
    },
    loading: () => renderer.loading(),
    dispose: () => renderer.dispose(),
  };
}
