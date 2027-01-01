import { reducedMotion } from '../motion.ts';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Camera as CameraRecord, Weather, Zone } from '@opensinnoh/contracts';
import { underSky, type Place } from './place.ts';
import { FOV_SCALE, needsPost, type EnhancedConfig } from './config.ts';
import { DOF_SHADER, GRADE_SHADER, SUN_SHADER } from './shaders.ts';
import { GroundMap } from './ground-map.ts';
import { Particles, particleKinds } from './particles.ts';
import { LampGlows } from './lamps.ts';
import { CastShadows, fallAt, fallByLamps, type Caster } from './cast-shadows.ts';
import { LampLight } from './lamp-light.ts';
import { PEOPLE, SceneLightPass } from './scene-light.ts';
import { photoMode } from '../photo.ts';
import { reduceFlashing } from '../flash.ts';
import { fieldTarget } from '../field-target.ts';
import { Cutaway } from '../cutaway.ts';
import { drawnWith, type Rehearsal } from '../programs.ts';
import { ashAt, bloomAt, goldenAt, gradeAt, nightAt, skyAt, sunSide, woodsAt } from './time.ts';

/**
 * Enhanced visuals (prototype; config.ts): a lazy chunk, loaded only once a config turns an effect on. The field
 * renderer hands it the camera after the DS placed it (`placeCamera`), the characters' shadows (`castShadows`) and
 * the composited DS frame (`begin` redirects the composite into this chunk's buffer, `finish` draws the particles,
 * the lamp glows and the post chain to the screen). The 2D layers (weather, darkness, fades) stay on top, unchanged.
 */

const DEG = Math.PI / 180;

/** Follow: the target's lag (seconds to close 63 %), how far ahead it looks (ticks of movement) and its leash. */
const FOLLOW_LAG = 0.2;
const LOOKAHEAD_TICKS = 10;
const LEASH = 30;
/** The camera stands once it is this near to where it goes (world units: far less than a pixel). */
const ARRIVED = 1e-4;

export interface Reach {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface EnhancedFrame {
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  /** The composite's depth (the field render's), the same camera's. */
  depth: THREE.Texture;
  /** Clock seconds since midnight. */
  seconds: number;
  mapType: Zone['mapType'];
  place: Place;
  /** A cave of rock (place.ts `isCavern`) that is dark but for its own lights: not under the DS's circle of dark, which stays as it is. */
  cavern: boolean;
  /** The colour the area light gives a character. */
  actorLight: THREE.Color;
  /** The weather over the ground (weather.ts `overGround`). */
  weather: { fair: boolean; particles: boolean; rain: number; ash: number };
  /** The field is fogged: no sun, and the bloom spares the fog's pale colour. */
  fog: boolean;
  /** The player's feet (world), for the focus. */
  player: THREE.Vector3 | null;
  /** The camera target (world). */
  target: THREE.Vector3;
  /** The light-source meshes to draw here (light-sources.ts), the same list while they stay, and the built chunks. */
  glows: readonly THREE.Mesh[];
  ground: readonly THREE.Object3D[];
  /** The field render's targets: its picture, and what the water is (composite.ts `FieldOutput.water`). */
  picture: THREE.Texture;
  field: THREE.Texture;
}

/** Contact shade's strength. */
const AO_STRENGTH = 0.55;
/** What moves runs this much slower under "reduce motion", and what twinkles also under "reduce flashing". */
const CALM = 0.12;
/** Seconds for the clouds' shadows to come and go with the weather. */
const CLOUDS_EASE = 3;
/** Seconds for rain to fill the puddles, and for them to dry after it. */
const WET = { fill: 8, dry: 60 };
/** How far the lava lights falling ash by day, against the night. */
const ASH_DUSK = 0.6;
/** Seconds for a cave's dark to come once Flash has lit it (as its circle opens). */
const CAVE_EASE = 0.5;
/** The player's light in a cave is held this far over the feet, world units. */
const TORCH_HEIGHT = 30;

export class EnhancedPipeline {
  private config: EnhancedConfig;
  private readonly composer: EffectComposer;
  readonly light = new SceneLightPass();
  readonly bloom: UnrealBloomPass;
  readonly sun: ShaderPass;
  readonly dofH: ShaderPass;
  /** The last pass, and the same with the depth of field's second half in it: the one or the other. */
  readonly grade: ShaderPass;
  readonly focusGrade: ShaderPass;
  private readonly particles = new Particles();
  private readonly ground = new GroundMap();
  private readonly lamps = new LampGlows();
  /** The lamps' light on the ground, from the first night on; its grain is the config's. */
  private pools: LampLight | null = null;
  /** How much lamps lit the last frame, 0..1. */
  private lampLevel = 0;
  private readonly casts = new CastShadows();
  /** This frame's people, for the shadows and the puddles. */
  private casters: readonly Caster[] = [];
  /** How thick the ash fell in the last frame, 0..1. */
  private ash = 0;
  private readonly calm = reducedMotion();
  /** Seconds of what moves and what twinkles, the clouds' share, and a cave's dark's and the wet ground's (null: a new map). */
  private readonly clock = { last: performance.now(), moves: 0, twinkles: 0, clouds: 1, cave: null as number | null, wet: null as number | null };
  private readonly size = new THREE.Vector2(1, 1);
  private dsPixel = 1;
  private follow: { aim: THREE.Vector3; ahead: THREE.Vector3; last: number } | null = null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    config: EnhancedConfig,
  ) {
    this.config = config;
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(1);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.5, 0.85);
    this.sun = new ShaderPass(SUN_SHADER);
    this.dofH = new ShaderPass(DOF_SHADER);
    this.grade = new ShaderPass(GRADE_SHADER);
    this.focusGrade = new ShaderPass(GRADE_SHADER);
    this.focusGrade.material.defines.FOCUS = '';
    // The halos are added by the pass that reads the picture next (shaders.ts `PICTURE`).
    this.bloom.blendMaterial.visible = false;
    for (const p of [this.sun, this.dofH, this.grade, this.focusGrade]) {
      uniforms(p).tBloom!.value = this.bloom.renderTargetsHorizontal[0]!.texture;
      // What the buffer held is not read back to be drawn over.
      p.clear = true;
    }
    for (const p of [this.light, this.bloom, this.sun, this.dofH, this.grade, this.focusGrade]) this.composer.addPass(p);
    this.setConfig(config);
    renderer.domElement.addEventListener('webglcontextrestored', this.restored);
  }

  /** The browser gave the graphics back, its pictures empty: the lamps' light is one that is kept from frame to frame. */
  private readonly restored = () => {
    this.pools?.dispose();
    this.pools = null;
  };

  setConfig(config: EnhancedConfig): void {
    if (config.camera !== this.config.camera) this.follow = null;
    const resize = config.lowPower !== this.config.lowPower;
    this.config = config;
    this.light.configure({ mirror: config.water === 'mirror' && !config.lowPower, low: config.lowPower, caves: config.caves });
    if (!config.casts) this.casts.dispose();
    if (resize || !config.pools) {
      this.pools?.dispose();
      this.pools = null;
    }
    if (resize) this.setSize(this.size.x, this.size.y, this.dsPixel);
    // Phones: the cheaper depth of field (shaders.ts `LOW`).
    for (const pass of [this.dofH, this.focusGrade]) {
      const low = 'LOW' in pass.material.defines;
      if (low === config.lowPower) continue;
      if (config.lowPower) pass.material.defines.LOW = '';
      else delete pass.material.defines.LOW;
      pass.material.needsUpdate = true;
    }
  }

  /** The drawing buffer's size in device pixels, `dsPixel` of them to a DS pixel. */
  setSize(width: number, height: number, dsPixel: number): void {
    this.size.set(width, height);
    this.dsPixel = dsPixel;
    this.light.setPixels(width, height, dsPixel);
    this.composer.setSize(width, height);
    // Phones: the bloom's mip chain at a quarter of the pixels (UnrealBloomPass's mip count is fixed).
    if (this.config.lowPower) this.bloom.setSize(Math.max(2, Math.round(width / 2)), Math.max(2, Math.round(height / 2)));
  }

  /** The post chain's quality: `phone` takes the cheaper passes and a quarter-size bloom. */
  get quality(): 'full' | 'phone' {
    return this.config.lowPower ? 'phone' : 'full';
  }

  /** How dark the cave is (0..1): what lies over the field is dark with it. */
  get cave(): number {
    return this.clock.cave ?? 0;
  }

  /** A new map: the follow camera snaps, and the weather has been what it is for a while. */
  reset(): void {
    this.clock.cave = null;
    this.clock.wet = null;
    this.follow = null;
  }

  /**
   * The angled camera, after the DS placed `camera` (`dsFov`: the DS preset's FOV widened to the view): lower pitch (`drawn`, degrees),
   * wider FOV, nearer, framing the same ground size at the target; `follow` lags and looks ahead of the target. The
   * view reaches farther, so the far plane moves out (fog then reads linear depth: composite.ts LinearFog). Returns how far the view reaches on the ground, for chunk loading, or
   * null when the DS camera stays: the camera is off, or the preset is orthographic, or
   * the place is not under the sky: caves show the void past their rooms and props south of the player cover it, and
   * Spear Pillar shows it past its platform.
   */
  placeCamera(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera, rec: CameraRecord, drawn: number, target: THREE.Vector3, velocity: THREE.Vector3, dsFov: number, zoom: number, place: Place): Reach | null {
    if (this.config.camera === 'off' || !underSky(place) || !(camera instanceof THREE.PerspectiveCamera)) {
      this.follow = null;
      return null;
    }
    const tan = Math.tan((dsFov / 2) * DEG) * FOV_SCALE;
    camera.fov = (2 * Math.atan(tan)) / DEG;
    camera.far = rec.far * 1.8;
    camera.updateProjectionMatrix();
    const pitch = drawn * DEG;
    const distance = (rec.distance + zoom) / FOV_SCALE;
    const aim = target.clone();
    if (this.config.camera === 'follow') {
      const now = performance.now();
      const ahead = velocity.clone().setY(0).multiplyScalar(LOOKAHEAD_TICKS);
      if (ahead.length() > LEASH) ahead.setLength(LEASH);
      if (!this.follow || this.follow.aim.distanceTo(target) > 96) this.follow = { aim: target.clone(), ahead, last: now };
      const f = this.follow;
      // Photo mode holds the world still, and the camera's lag with it.
      const k = photoMode() ? 0 : 1 - Math.exp(-Math.min(0.1, (now - f.last) / 1000) / FOLLOW_LAG);
      f.last = now;
      f.ahead.lerp(ahead, k * 0.5);
      if (f.ahead.distanceTo(ahead) < ARRIVED) f.ahead.copy(ahead);
      const goal = target.clone().add(f.ahead);
      f.aim.lerp(goal, k);
      if (f.aim.distanceTo(goal) < ARRIVED) f.aim.copy(goal);
      // The leash: the player never leaves the middle of the frame.
      const off = f.aim.clone().sub(target);
      if (off.length() > LEASH) f.aim.copy(target).add(off.setLength(LEASH));
      aim.copy(f.aim);
    }
    aim.y += 6;
    camera.position.set(0, -Math.sin(pitch) * distance, Math.cos(pitch) * distance).applyAxisAngle(new THREE.Vector3(0, 1, 0), rec.angle[1] * DEG).add(aim);
    camera.lookAt(aim);
    if (rec.angle[2]) camera.rotateZ(rec.angle[2] * DEG);
    camera.updateMatrixWorld();
    return groundReach(camera, target);
  }

  /**
   * The characters' shadows in their own shape, in place of the DS's round ones: away from the sun or the moon in fair
   * weather under the open sky, and from the lamps at night (cast-shadows.ts). Elsewhere the round ones stay.
   */
  castShadows(scene: THREE.Scene, casters: readonly Caster[], seconds: number, place: Place, fair: boolean, ground: (x: number, z: number, y: number) => number): void {
    this.casters = casters;
    if (!this.config.casts) return;
    const hour = seconds / 3600;
    const night = this.lampLevel;
    const sky = fallAt(hour);
    if (place !== 'open' || !fair) sky.alpha = 0;
    const lamps = night > 0 ? (this.pools?.lamps ?? []).filter((l) => !l.wide) : [];
    this.casts.update(scene, casters, (at) => fallByLamps(at, sky, lamps, night), ground);
  }

  /** What the shadows were last drawn as (cast-shadows.ts). */
  get shadowsDrawnAs(): readonly unknown[] {
    return this.config.casts ? this.casts.drawnAs : [];
  }

  /** Before frames without the enhanced look (the Distortion World, the binoculars). */
  dropShadows(): void {
    this.casters = [];
    this.casts.dispose();
  }

  /** The leaves over woods are light and shade on the ground, not the DS's layer over the picture. */
  lightsWoods(place: Place): boolean {
    return this.config.woods && place === 'woods';
  }

  /**
   * The weather's fog in woods: green haze by day, blue by night. The DS's is white, and the angled view reaches far into
   * it. Falling ash is warm (time.ts `ashAt`).
   */
  woodsFog(fog: NonNullable<Weather['fog']>, place: Place, seconds: number): NonNullable<Weather['fog']> {
    if (place === 'open' && this.ash > 0 && this.config.grade) return { ...fog, color: ashAt(seconds / 3600) };
    if (place !== 'woods' || (!this.config.woods && this.config.camera === 'off')) return fog;
    return { ...fog, color: woodsAt(seconds / 3600).haze };
  }

  /** The sky over the map's far edge, at the clock's hour and in the weather's rain. */
  sky(seconds: number, rain: number): readonly [number, number, number] {
    return skyAt(seconds / 3600, rain).sky;
  }

  /** Sends the composite to this chunk's buffer (call instead of drawing to the screen). */
  begin(): void {
    this.renderer.setRenderTarget(this.composer.readBuffer);
  }

  /** Particles and lamp glows into the buffer, then the post chain to the screen. */
  finish(frame: EnhancedFrame): void {
    const { camera, depth } = frame;
    // Where the DS light does not follow the clock, neither does the look, and there is no sun.
    const outdoors = underSky(frame.place);
    const hour = outdoors ? frame.seconds / 3600 : 12;
    const night = nightAt(frame.seconds / 3600);
    // No sun at night.
    // Fair weather may have a fog of its own (the DS's clearest skies, Route 208): it only colours what is far.
    const fogged = frame.fog && !frame.weather.fair;
    const sunOn = this.config.sun && frame.place === 'open' && night < 0.9 && !fogged;
    const golden = goldenAt(hour);
    const [w, h] = [this.size.x, this.size.y];
    const persp = camera instanceof THREE.PerspectiveCamera;
    const projScale = camera.projectionMatrix.elements[5]! * (h / 2);
    const lin = { uNear: camera.near, uFar: camera.far, uPersp: persp };
    const r = this.renderer;

    const { clock } = this;
    const now = performance.now();
    // Photo mode holds the wind and the water too.
    const dt = photoMode() ? 0 : Math.min(0.1, (now - clock.last) / 1000);
    clock.last = now;
    clock.moves += dt * (this.calm.matches ? CALM : 1);
    clock.twinkles += dt * (this.calm.matches || reduceFlashing() ? CALM : 1);
    clock.clouds = THREE.MathUtils.clamp(clock.clouds + (frame.weather.fair ? dt : -dt) / CLOUDS_EASE, 0, 1);

    const { rain, ash } = frame.weather;
    this.ash = ash;
    // The rain wets the ground whatever the look draws of it, so a look chosen in the rain finds it wet.
    const wants = outdoors ? rain : 0;
    clock.wet = clock.wet === null ? wants : wants > clock.wet ? Math.min(wants, clock.wet + dt / WET.fill) : Math.max(wants, clock.wet - dt / WET.dry);
    const wet = this.config.water !== 'off' ? clock.wet : 0;
    if (frame.place === 'open' && (this.config.particles || wet > 0)) this.ground.update(frame.ground, frame.target);

    const cavern = this.config.caves && frame.cavern;
    clock.cave = clock.cave === null ? Number(cavern) : THREE.MathUtils.clamp(clock.cave + (cavern ? dt : -dt) / CAVE_EASE, 0, 1);

    // Only light past white blooms (time.ts `bloomAt`), and only the glows and the particles that add light bring any.
    let glows = false;
    if (this.config.particles) {
      const kinds = particleKinds(frame.place, frame.mapType, frame.seconds / 3600, frame.weather);
      this.particles.draw(r, { camera, target: frame.target, kinds, depth, picture: frame.picture, ground: this.ground, width: w, height: h, projScale, persp, time: clock.moves, cave: clock.cave });
      glows = kinds.some((k) => k.additive);
    }
    // Lamps and windows light at night, and lava under its ash by day too; what a mod calls a lamp lights a cave too, or a place where it is always night.
    const lampLevel = outdoors ? Math.max(night, ash * ASH_DUSK) : frame.place === 'cave' && frame.glows.length ? 1 : 0;
    this.lampLevel = lampLevel;
    if (this.config.lamps && lampLevel > 0.05) glows = this.lamps.draw(r, camera, frame.glows, depth, w, h, persp, lampLevel) || glows;

    this.light.enabled = this.config.ao || (this.config.pools > 0 && lampLevel > 0) || clock.cave > 0 || (outdoors && (this.config.clouds || this.config.woods || this.config.water !== 'off'));
    if (this.light.enabled) {
      const strength = this.config.pools * lampLevel;
      if (strength > 0 || clock.cave > 0) {
        this.pools ??= new LampLight(this.config.lowPower ? 320 : 640);
        this.pools.update(r, frame.glows, frame.ground, frame.target);
      }
      this.light.set({
        camera,
        depth,
        field: frame.field,
        target: frame.target,
        time: clock.moves,
        twinkle: clock.twinkles,
        ao: this.config.ao ? AO_STRENGTH : 0,
        clouds: this.config.clouds && frame.place === 'open' ? clock.clouds * (1 - night) : 0,
        canopy: { amount: this.lightsWoods(frame.place) ? 1 : 0, ...woodsAt(hour) },
        lamps: { strength, map: this.pools?.texture ?? null, middle: this.pools?.middle ?? frame.target },
        cave: { amount: clock.cave, torch: (frame.player ?? frame.target).clone().add(new THREE.Vector3(0, TORCH_HEIGHT, 0)), actor: actorInTorch(frame.actorLight), heights: (clock.cave > 0 && this.pools?.smoothHeights(r)) || null },
        water: outdoors && this.config.water !== 'off' ? 1 : 0,
        rain,
        wet,
        // The land is dark long before the evening sky is.
        shine: 0.8 - 0.25 * golden,
        ground: this.ground,
        people: wet > 0 ? this.people(camera) : [],
        ...skyAt(hour, rain),
      });
    }
    this.bloom.enabled = glows && (this.config.bloom || this.config.lamps);
    if (this.bloom.enabled) {
      const b = bloomAt(hour, this.config.lamps);
      this.bloom.strength = fogged ? b.strength * 0.5 : b.strength;
      this.bloom.threshold = fogged ? Math.max(b.threshold, 0.99) : b.threshold;
      this.bloom.radius = b.radius;
    }
    // A glare at the low sun only: by day it was a faint veil that hung on the picture.
    this.sun.enabled = sunOn && golden > 0;
    if (this.sun.enabled) {
      const side = sunSide(hour, w / h);
      const u = uniforms(this.sun);
      (u.uSun!.value as THREE.Vector2).set(side.x + 0.5, side.y + 0.5);
      u.uIntensity!.value = golden * (1 - night);
      u.uAspect!.value = w / h;
      (u.uColor!.value as THREE.Color).setRGB(1, 0.78 + 0.2 * (1 - golden), 0.45 + 0.4 * (1 - golden));
    }
    // Rooms are too small to be a miniature: there the blur ate half the furniture.
    const dof = this.config.dof && frame.place !== 'indoors';
    // Phones blur once (a disc), in the last pass.
    this.dofH.enabled = dof && !this.config.lowPower;
    this.focusGrade.enabled = dof;
    this.grade.enabled = !dof;
    const last = dof ? this.focusGrade : this.grade;
    const next = [this.sun, this.dofH, last].find((p) => p.enabled)!;
    for (const p of [this.sun, this.dofH, last]) uniforms(p).uBlooms!.value = this.bloom.enabled && p === next;
    if (dof) {
      const focus = (frame.player ?? frame.target).clone().add(new THREE.Vector3(0, 12, 0));
      const view = focus.clone().applyMatrix4(camera.matrixWorldInverse);
      const screen = focus.clone().project(camera);
      const focusZ = persp ? -view.z : camera.near + ((screen.z + 1) / 2) * (camera.far - camera.near);
      for (const [pass, dir] of [
        [this.dofH, new THREE.Vector2(1 / w, 0)],
        [this.focusGrade, new THREE.Vector2(0, 1 / h)],
      ] as const) {
        (uniforms(pass).uTexel!.value as THREE.Vector2).set(1 / w, 1 / h);
        set(pass, { tDepth: depth, uDir: dir, uFocusY: screen.y * 0.5 + 0.5, uFocusZ: focusZ, uBand: 0.24, uMaxR: Math.max(3, h / 140) });
        setLin(pass, lin);
      }
    }
    const g = gradeAt(hour, this.config.grade, sunOn);
    const u = uniforms(last);
    (u.uGain!.value as THREE.Vector3).set(...g.gain);
    (u.uLift!.value as THREE.Vector3).set(...g.lift);
    u.uSat!.value = g.saturation;
    u.uContrast!.value = g.contrast;
    u.uExposure!.value = g.exposure;
    u.uCalm!.value = g.calm;
    u.uVignette!.value = g.vignette;
    (u.uSunset!.value as THREE.Vector3).set(...g.sunset);
    u.uSunsetAmt!.value = g.sunsetAmount;
    this.composer.render(0);
    // EffectComposer restores the target it started on (`begin`'s buffer): the 2D layers after this (weather, darkness,
    // tints, fades) go to the screen.
    this.renderer.setRenderTarget(null);
  }

  /** The people nearest the bottom of the picture, where they stand on it (scene-light.ts `people`). */
  private people(camera: THREE.Camera): THREE.Vector4[] {
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const on = (at: THREE.Vector3) => at.project(camera).add(new THREE.Vector3(1, 1, 0)).multiply(new THREE.Vector3(this.size.x / 2, this.size.y / 2, 1));
    return this.casters
      .filter((c) => c.visible)
      .map((c) => {
        const feet = on(c.feet.clone());
        const height = on(c.at.clone().addScaledVector(up, c.size)).y - on(c.at.clone()).y;
        return new THREE.Vector4(feet.x, feet.y, height / 2, height);
      })
      .filter((p) => Math.abs(p.x - this.size.x / 2) < this.size.x / 2 + p.z && p.y > 0 && p.y < this.size.y)
      .sort((a, b) => a.y - b.y)
      .slice(0, PEOPLE);
  }

  /** Frees everything not kept by `Programs` rehearsal, including the canvas listener and unused render targets. */
  disposeUnused(keep: ReadonlySet<THREE.Material>): void {
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.restored);
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.composer.dispose();
    for (const pass of [this.sun, this.dofH, this.grade, this.focusGrade]) {
      uniforms(pass).tBloom!.value = null;
      if (!keep.has(pass.material)) pass.dispose();
    }
    for (const u of ['blurTexture1', 'blurTexture2', 'blurTexture3', 'blurTexture4', 'blurTexture5']) {
      if (this.bloom.compositeMaterial.uniforms[u]) this.bloom.compositeMaterial.uniforms[u]!.value = null;
    }
    for (const rt of this.bloom.renderTargetsHorizontal) rt.dispose();
    for (const rt of this.bloom.renderTargetsVertical) rt.dispose();
    this.bloom.renderTargetBright.dispose();
    this.bloom.blendMaterial.dispose();
    if (!keep.has(this.bloom.materialHighPassFilter)) this.bloom.materialHighPassFilter.dispose();
    for (const m of this.bloom.separableBlurMaterials) if (!keep.has(m)) m.dispose();
    if (!keep.has(this.bloom.compositeMaterial)) this.bloom.compositeMaterial.dispose();
    this.light.disposeUnused(keep);
    this.pools?.dispose();
    this.casts.dispose();
    this.particles.dispose();
    this.ground.dispose();
    this.lamps.dispose();
  }

  dispose(): void {
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.restored);
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.composer.dispose();
    for (const p of [this.light, this.sun, this.dofH, this.grade, this.focusGrade]) p.dispose();
    this.pools?.dispose();
    this.casts.dispose();
    this.bloom.dispose();
    this.particles.dispose();
    this.ground.dispose();
    this.lamps.dispose();
  }
}

/**
 * Everything a style can draw, once each (programs.ts): asked for before the style is shown, its first frame waits for
 * nothing, and neither does its first night, lamp, cave or low sun.
 */
export function enhancedPrograms(renderer: THREE.WebGLRenderer, config: EnhancedConfig): Rehearsal[] {
  const p = new EnhancedPipeline(renderer, config);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const { bloom, light } = p;
  const lampLight = config.pools > 0 || config.caves ? new LampLight(1) : null;
  const passes: THREE.Material[] = [
    ...(needsPost(config) ? [...light.materials, p.grade.material] : []),
    ...(config.bloom || config.lamps ? [bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial] : []),
    ...(config.sun ? [p.sun.material] : []),
    ...(config.dof ? [p.focusGrade.material, ...(config.lowPower ? [] : [p.dofH.material])] : []),
    ...(config.lamps ? LampGlows.rehearsal(config.caves) : []),
    ...(lampLight ? lampLight.materials : []),
  ];
  p.disposeUnused(new Set(passes));
  lampLight?.disposeUnused();
  const cutaway = config.camera !== 'off' ? new Cutaway() : null;
  const postObjects = [...passes.map(drawnWith), ...(config.particles ? [Particles.rehearsal()] : [])];
  const fieldObjects = [...(config.casts ? [CastShadows.rehearsal()] : []), ...(cutaway ? cutaway.quads : [])];
  const rehearsals: Rehearsal[] = [];
  if (postObjects.length) rehearsals.push({ target, objects: postObjects });
  else target.dispose();
  if (fieldObjects.length) rehearsals.push({ target: fieldTarget(), objects: fieldObjects, ...(cutaway ? { cleanup: () => cutaway.disposePicture() } : {}) });
  else cutaway?.dispose();
  return rehearsals;
}

/** What brings a character under the area light `light` near its own colours, as it stands in the player's light. */
function actorInTorch(light: THREE.Color): THREE.Color {
  const { r, g, b } = light.clone().convertLinearToSRGB();
  const own = (v: number) => Math.max(1, 0.9 / Math.max(0.3, v));
  return new THREE.Color(own(r), own(g), own(b));
}

function uniforms(pass: ShaderPass): Record<string, THREE.IUniform> {
  return pass.uniforms as Record<string, THREE.IUniform>;
}

function set(pass: ShaderPass, values: Record<string, unknown>): void {
  const u = uniforms(pass);
  for (const [k, v] of Object.entries(values)) u[k]!.value = v;
}

function setLin(pass: ShaderPass, lin: { uNear: number; uFar: number; uPersp: boolean }): void {
  const u = uniforms(pass);
  u.uNear!.value = lin.uNear;
  u.uFar!.value = lin.uFar;
  u.uPersp!.value = lin.uPersp;
}

/** Where the view's corner rays meet the ground through the target (relative to it); a ray over the horizon stops at the far plane. */
function groundReach(camera: THREE.PerspectiveCamera, target: THREE.Vector3): Reach {
  const r = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const near = new THREE.Vector3(x, y, -1).unproject(camera);
    const far = new THREE.Vector3(x, y, 1).unproject(camera);
    const t = near.y > target.y && far.y < target.y ? (near.y - target.y) / (near.y - far.y) : 1;
    const p = near.lerp(far, t).sub(target);
    r.minX = Math.min(r.minX, p.x);
    r.maxX = Math.max(r.maxX, p.x);
    r.minZ = Math.min(r.minZ, p.z);
    r.maxZ = Math.max(r.maxZ, p.z);
  }
  return r;
}
