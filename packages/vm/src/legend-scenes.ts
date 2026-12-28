/**
 * HeartGold's legends' scenes (docs/research/johto-expansion.md J10): the feather's light (scrcmd_pokemon_misc.c
 * ScrCmd_ShowLegendaryWing), the Clear Bell on Bell Tower with its leaves, camera and the bird's landing
 * (legend_cutscene_camera.c), and Ho-Oh's flight (ScrCmd_Cinematic, overlay 106). Lugia's are SoulSilver's alone.
 */
import type { Camera, StoryActor, StoryAssets, StorySceneView, Vec3 } from '@opensinnoh/contracts';
import { dayPeriod } from '@opensinnoh/core';
import type { Handler, Runner } from './runner.ts';

const TURN = (2 * Math.PI) / 65536;
const SE = { wing: 2319, flap: 2314, sky: { 0: 2352, 0x28: 2350, 0x4e: 2354, 0x62: 2351 } as Record<number, number>, tower: 2349 };
const PLAYER = 255;
/** Ho-Oh: its place among the roof's objects and its two animations, the wings' beat and the wings spread. */
const HO_OH = { species: 250, localId: 5, beat: 'hg-seq-27-0', spread: 'hg-seq-27-1' };

/** sCameraParam_HeartGold and sCameraOffset_HeartGold: pitch, half the view angle (both 65536ths of a turn) and the target's offset. */
const SHOTS: readonly { pitch: number; fov: number; offset: Vec3 }[] = [
  { pitch: -0xa9e, fov: 0x5c1, offset: [-195, -148.605, -45.19165] },
  { pitch: -0xa9e, fov: 0x5c1, offset: [198, -148.605, -45.19165] },
  { pitch: -0x89e, fov: 0xcc1, offset: [0, -35.751708984375, -23.0476] },
  { pitch: -0x45e, fov: 0xcc1, offset: [0, 495.6323, 28.73] },
];
const SHOT_DISTANCE = 666.922119140625;
/** The camera's two pans: to a shot, in ticks. */
const PANS = [
  { shot: 0, ticks: 200 },
  { shot: 3, ticks: 20 },
];
/** Where the four corners' bells ring, from the player. */
const CORNERS: readonly Vec3[] = [[200, -73, 144], [-198, -73, 144], [200, -73, -270], [-198, -73, -270]];
const LEAVES = { pictures: 6, ticks: 6 };

type Shot = { pitch: number; fov: number; distance: number; offset: Vec3 };

/** The effects over the field, one scene: each command starts or ends a part, and a background task draws it every tick. */
class LegendField {
  private readonly at: Vec3;
  private bell: { state: 'none' | 'rise' | 'idle' | 'shimmer'; tick: number; corners: boolean } = { state: 'none', tick: 0, corners: false };
  private leaves: number | null = null;
  private camera: Shot | null = null;
  private pan: { from: Shot; to: Shot; tick: number; ticks: number } | null = null;
  /** One model played at a place. */
  effect: { asset: string; tick: number; position: Vec3 } | null = null;

  constructor(
    private readonly r: Runner,
    private readonly data: StoryAssets,
  ) {
    this.at = r.field.objectPosition(PLAYER);
  }

  play(asset: string, offset: Vec3 = [0, 0, 0]): void {
    this.effect = { asset, tick: 0, position: [this.at[0] + offset[0], this.at[1] + offset[1], this.at[2] + offset[2]] };
  }
  /** The effect's last frame shows. */
  played(): boolean {
    return this.effect!.tick >= this.frames(this.effect!.asset) - 1;
  }
  frames(asset: string): number {
    return this.data.models[asset]!.frames;
  }

  rise(): void {
    this.bell = { state: 'rise', tick: 0, corners: false };
  }
  hideBell(): void {
    this.bell = { state: 'none', tick: 0, corners: false };
  }
  idle(): boolean {
    return this.bell.state === 'idle';
  }
  shimmer(corners: boolean): void {
    this.bell = { state: 'shimmer', tick: 0, corners };
  }
  setLeaves(on: boolean): void {
    this.leaves = on ? 0 : null;
  }

  private static shot(n: number): Shot {
    return { ...SHOTS[n]!, distance: SHOT_DISTANCE };
  }
  moveCamera(n: number): void {
    this.camera = LegendField.shot(n);
  }
  panCamera(n: number): void {
    const { shot, ticks } = PANS[n]!;
    const field = this.r.registries.cameras.get(this.r.registries.zones.get(this.r.field.player().zone)!.camera)!;
    const from = this.camera ?? { pitch: field.angle[0] / (360 / 65536), fov: field.fovY / (720 / 65536), distance: field.distance, offset: [0, 0, 0] as Vec3 };
    this.pan = { from, to: LegendField.shot(shot), tick: 0, ticks };
  }
  panDone(): boolean {
    return !this.pan;
  }

  step(): void {
    if (this.effect) this.effect.tick++;
    const b = this.bell;
    b.tick++;
    if (b.state === 'rise' && b.tick >= this.frames('bell-rise')) this.bell = { state: 'idle', tick: 0, corners: false };
    if (b.state === 'shimmer' && b.tick >= this.frames('bell-shimmer')) this.bell = { state: 'idle', tick: 0, corners: false };
    if (this.leaves !== null) this.leaves++;
    if (this.pan) {
      const { from, to, ticks } = this.pan;
      const part = ++this.pan.tick / ticks;
      const mix = (a: number, z: number) => a + (z - a) * part;
      this.camera = { pitch: mix(from.pitch, to.pitch), fov: mix(from.fov, to.fov), distance: mix(from.distance, to.distance), offset: from.offset.map((v, i) => mix(v, to.offset[i]!)) as Vec3 };
      if (part >= 1) this.pan = null;
    }
    this.draw();
  }

  draw(): void {
    const actors: StoryActor[] = [];
    const { state, tick, corners } = this.bell;
    if (state === 'rise') actors.push({ key: 'bell-rise', asset: 'bell-rise', tick, position: this.at });
    if (state === 'idle') actors.push({ key: 'bell', asset: 'bell', tick: tick % this.frames('bell'), position: this.at });
    if (state === 'shimmer') {
      actors.push({ key: 'bell-shimmer', asset: 'bell-shimmer', tick, position: this.at });
      if (corners) CORNERS.forEach((c, i) => actors.push({ key: `corner-${i}`, asset: 'bell-corner', tick, position: [this.at[0] + c[0], this.at[1] + c[1], this.at[2] + c[2]] }));
    }
    if (this.effect) actors.push({ key: 'effect', ...this.effect, tick: Math.min(this.effect.tick, this.frames(this.effect.asset) - 1) });
    const view: StorySceneView = { kind: 'legend-field', phase: state, tick, actors, brightness: 0 };
    if (this.leaves !== null) {
      const n = Math.floor(this.leaves / LEAVES.ticks) % LEAVES.pictures;
      view.overlays = [
        { image: `leaves-near-${n}`, x: -this.leaves, y: -this.leaves },
        { image: `leaves-far-${n}`, x: this.leaves, y: -this.leaves },
      ];
    }
    if (this.camera) {
      const { pitch, fov, distance, offset } = this.camera;
      const camera: Camera = {
        id: this.r.registries.zones.get(this.r.field.player().zone)!.camera,
        sourceIndex: 0,
        distance,
        angle: [(pitch * 360) / 65536, 0, 0],
        projection: 'perspective',
        fovY: (fov * 720) / 65536,
        near: 150,
        far: 1700,
      };
      view.fieldCamera = { camera, target: [this.at[0] + offset[0], this.at[1] + offset[1], this.at[2] + offset[2]] };
    }
    this.r.field.setStoryScene(view);
  }
}

/** BIRD_FINAL_APPROACH: Ho-Oh comes down over the tower, one unit a tick, beating its wings; it spreads them, and cries. */
function* landing(r: Runner, scene: LegendField): Generator<void> {
  const { localId } = HO_OH;
  const se = r.source('sequences', SE.flap)!;
  for (let above = 120; above > 0; above--) {
    r.field.poseObject(localId, HO_OH.beat, above);
    // The script has placed it hidden (its hide_object).
    if (above === 120) r.field.setObjectVisible(localId, true);
    if ((120 - above) % 24 === 0) r.audio.playSe(se);
    yield;
  }
  r.field.poseObject(localId, HO_OH.beat, 0);
  for (let i = 0; i < 60; i++) yield;
  r.field.poseObject(localId, HO_OH.spread, 0);
  for (let i = 0; i < 50; i++) yield;
  scene.play('cry', [0, 40, -16]);
  r.audio.playCry(r.source('species', HO_OH.species)!);
  for (let i = 0; i < 65 || !scene.played(); i++) yield;
  scene.effect = null;
  r.field.poseObject(localId, null, 0);
  for (let i = 0; i < 30; i++) yield;
}

/** The flight's two parts (overlay 106): Ho-Oh crosses the sky, then comes to the tower. Angles in 65536ths of a turn. */
const FLIGHT = [
  { asset: 'sky', distance: 1204.0791, pitch: 0x0c80, yaw: -0x2720, fov: 0x881, target: [602.4971, 578.5115, -604.9076] as Vec3, near: 9, out: 0x81, fade: [16, -16, 6] },
  { asset: 'tower', distance: 442.082, pitch: -0x135e, yaw: -0x7c80, fov: 0x381, target: [-18.498, -32.8809, 58.9812] as Vec3, near: 150, out: 0xbe, fade: [-16, 16, 10] },
] as const;
/** The fades into each part, in ticks. */
const FLIGHT_IN = 6;
const FLIGHT_FAR = 1700;

function* flight(r: Runner, data: StoryAssets): Generator<void> {
  const period = dayPeriod(r.clock().hour);
  const hour = period === 'twilight' ? 'dusk' : period === 'morning' || period === 'day' ? 'day' : 'night';
  for (const part of FLIGHT) {
    const asset = `${part.asset}-${hour}`;
    const [from, to, ticks] = part.fade;
    const pitch = part.pitch * TURN;
    const yaw = part.yaw * TURN;
    const { distance, target } = part;
    const position: Vec3 = [
      target[0] + distance * Math.sin(yaw) * Math.cos(pitch),
      target[1] - distance * Math.sin(pitch),
      target[2] + distance * Math.cos(yaw) * Math.cos(pitch),
    ];
    const last = data.models[asset]!.frames - 1;
    for (let tick = 0; tick < part.out + ticks || (part.asset === 'sky' && tick < last); tick++) {
      const se = part.asset === 'sky' ? SE.sky[tick] : tick % 64 === 0 ? SE.tower : undefined;
      if (se) r.audio.playSe(r.source('sequences', se)!);
      const out = Math.min(1, Math.max(0, (tick + 1 - part.out) / ticks));
      r.field.setStoryScene({
        kind: 'legend-app',
        phase: part.asset,
        tick,
        actors: [{ key: part.asset, asset, tick: Math.min(tick, last), position: [0, 0, 0] }],
        camera: { position, target, fovY: (part.fov * 720) / 65536, near: part.near, far: FLIGHT_FAR },
        brightness: out > 0 ? to * out : from * Math.max(0, 1 - (tick + 1) / FLIGHT_IN),
      });
      yield;
    }
  }
}

export function legendHandlers(r: Runner): Record<string, Handler> {
  let scene: LegendField | null = null;
  let update: (() => void) | null = null;
  const data = (): StoryAssets => {
    const d = r.tables().legendScenes;
    if (!d) throw new Error("the legends' scenes are missing");
    return d;
  };
  const end = () => {
    if (update) r.backgroundTasks.delete(update);
    update = scene = null;
    r.field.setStoryScene(null);
  };
  const begin = (): LegendField => {
    const s = (scene = new LegendField(r, data()));
    const { zone } = r.field.player();
    update = () => (r.field.player().zone === zone ? s.step() : end());
    r.backgroundTasks.add(update);
    return s;
  };
  /** The Clear Bell's scene. */
  const live = (): LegendField => {
    if (!scene) throw new Error('no Clear Bell scene is on');
    return scene;
  };
  const run = (task: Generator<void>, then: () => void) => () => {
    if (!task.next().done) return false;
    then();
    return true;
  };

  return {
    // The feather's light rises at the player and turns while the map's third script runs (it draws the sage aside).
    show_legendary_wing: (t, c, a) => {
      const wing = (['rainbow', 'silver'] as const)[r.val(t, a[0])];
      if (!wing) throw new Error(`show_legendary_wing: no wing ${r.val(t, a[0])}`);
      const s = begin();
      const { label } = c;
      function* light(): Generator<void> {
        s.play(`${wing}-begin`);
        while (!s.played()) yield;
        t.contexts[1] = r.newContext(label.replace(/(_\d+|\/off_[0-9a-f]+)$/, '_002') as typeof label);
        do {
          s.play(`${wing}-loop`);
          while (!s.played()) yield;
        } while (t.contexts[1]);
        s.play(`${wing}-end`);
        while (!s.played()) yield;
      }
      r.audio.playSe(r.source('sequences', SE.wing)!);
      return r.pause(c, run(light(), end));
    },
    legend_cutscene_clear_bell_anim_begin: () => (begin(), 'continue'),
    legend_cutscene_clear_bell_rise_from_bag: () => (live().rise(), 'continue'),
    legend_cutscene_clear_bell_shimmer: (t, c, a) => {
      const s = live();
      const corners = r.val(t, a[0]) === 0;
      if (s.idle()) return s.shimmer(corners), 'continue';
      return r.pause(c, () => s.idle() && (s.shimmer(corners), true));
    },
    legend_cutscene_waves_or_leaves_effect_begin: () => (live().setLeaves(true), 'continue'),
    legend_cutscene_waves_or_leaves_effect_end: () => (live().setLeaves(false), 'continue'),
    legend_cutscene_move_camera_to: (t, _c, a) => (live().moveCamera(r.val(t, a[0])), 'continue'),
    legend_cutscene_pan_camera_to: (t, _c, a) => (live().panCamera(r.val(t, a[0])), 'continue'),
    legend_cutscene_wait_camera_pan: (_t, c) => {
      const s = live();
      return r.pause(c, () => s.panDone());
    },
    // The camera stays up on the sky until the flight.
    legend_cutscene_clear_bell_anim_end: () => (live().hideBell(), 'continue'),
    cinematic: (t, c, a) => {
      if (r.val(t, a[0]) !== 0) throw new Error("cinematic: only Ho-Oh's flight is here");
      end();
      return r.pause(c, run(flight(r, data()), () => {
        end();
        r.fieldReturn();
      }));
    },
    legend_cutscene_bird_final_approach: (_t, c) => r.pause(c, run(landing(r, begin()), end)),
  };
}
