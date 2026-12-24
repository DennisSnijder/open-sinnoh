/**
 * The flash a battle starts with (decomp SysTask_SetupUI): one colour of the place all over, the terrain's own particles
 * in two waves, each with its sound, and a fade to white (black in a cave) out of which the scene comes; then the message
 * window lights.
 */
import { bySource } from '@opensinnoh/core';
import { baseNs, type AnimParticle, type BattleDeps, type BattleSetup, type BattleView, type TimeOfDay } from '@opensinnoh/contracts';
import { ParticleCamera } from '../anim/camera.ts';
import { ParticleManager, SplRandom } from '../anim/spl.ts';
import { SE } from './sounds.ts';

const rgb = (r: number, g: number, b: number) => r | (g << 5) | (b << 10);
const WHITE = 0x7fff;
type Colors = Record<TimeOfDay, number>;
const always = (c: number): Colors => ({ day: c, twilight: c, night: c });
const OPEN: Colors = { day: rgb(17, 26, 30), twilight: rgb(30, 17, 0), night: rgb(0, 16, 23) };
const FOREST = always(rgb(11, 21, 5));
const SNOW: Colors = { day: rgb(31, 26, 31), twilight: rgb(31, 26, 22), night: rgb(24, 22, 22) };
const CAVE = always(rgb(5, 5, 7));
/** By background number (decomp sBackgroundColors); every later one, a room, is white. */
const COLORS = [OPEN, OPEN, OPEN, FOREST, OPEN, SNOW, always(WHITE), always(WHITE), always(WHITE), CAVE, CAVE, CAVE];
/** By terrain number, the first wave's member of waza_particle.narc; the second's is the next (decomp sTerrainFlashAnimIDs). */
const PARTICLES = [0x9, 0x17, 0x5, 0x13, 0xd, 0x11, 0xf, 0x7, 0x15, 0xb, 0x19, 0xb, 0xb, 0xb, 0xb, 0xb, 0xb, 0x15, 0xb, 0xb, 0xb, 0xb, 0xb, 0xb];

/** Frames of the task, from 1: the fade out begins, the second wave, its sound, the scene is back and the fade lifts. */
const OUT = 10;
const SECOND = 20;
const SECOND_SOUND = 23;
/** The platforms and who stands on them stay away until this frame, too (Task_SetEncounter, Task_SetTrainerEncounter). */
export const SCENE_BACK = 28;
/** The message window, black until then, begins to light. */
const WINDOW = 50;
/** PaletteData_StartFade without a wait: two sixteenths a frame. */
const fade = (frame: number, from: number): number => Math.min(16, Math.max(0, 2 * (frame - from)));
const blend = (a: number, b: number, k: number): number => {
  const part = (shift: number) => {
    const from = (a >> shift) & 31;
    return (from + ((((b >> shift) & 31) - from) * k >> 4)) << shift;
  };
  return part(0) | part(5) | part(10);
};

export class TerrainFlash {
  private frame = 0;
  private readonly from: number;
  private readonly to: number;
  private readonly waves: ParticleManager[];
  private particles: AnimParticle[] = [];
  private readonly sound: (n: number) => void;

  private constructor(deps: BattleDeps, background: number, terrain: number, time: TimeOfDay, sound: (n: number) => void) {
    const colors = COLORS[background];
    this.from = colors ? colors[time] : WHITE;
    this.to = colors === CAVE ? 0 : WHITE;
    this.sound = sound;
    const reg = deps.registries;
    const member = PARTICLES[terrain]!;
    const rng = new SplRandom((deps.seed ^ 0x7e44a1f5) >>> 0);
    // A pack without the ROM's animations has no particles.
    this.waves = (reg.battleAnimData.size ? [member, member + 1] : []).map((n) => {
      const system = bySource(reg.particleSystems, n, baseNs(reg));
      if (!system) throw new Error(`battle: no particle system ${n} in the packs, for terrain ${terrain}`);
      return new ParticleManager(system, new ParticleCamera(), rng);
    });
  }

  /** Null where the setup has no scene of the ROM's. */
  static of(deps: BattleDeps, setup: Pick<BattleSetup, 'background' | 'terrain' | 'time'>, sound: (n: number) => void): TerrainFlash | null {
    const { registries: reg } = deps;
    const background = setup.background && reg.battleBackgrounds.get(setup.background)?.sourceIndex;
    const terrain = setup.terrain && reg.battleTerrains.get(setup.terrain)?.sourceIndex;
    if (typeof background !== 'number' || typeof terrain !== 'number' || terrain >= PARTICLES.length) return null;
    return new TerrainFlash(deps, background, terrain, setup.time, sound);
  }

  /** One frame, from the first after the cut-in; false once it is over. */
  tick(): boolean {
    const frame = ++this.frame;
    if (frame === 1) this.sound(SE.terrainFlash);
    if (frame === SECOND_SOUND) this.sound(SE.terrainFlash2);
    this.waves.forEach((w, i) => {
      if (frame === (i ? SECOND : 1)) for (let e = 0; e < w.system.emitters.length; e++) w.createEmitter(e, () => {});
    });
    this.particles = [];
    for (const w of this.waves) w.draw(this.particles);
    for (const w of this.waves) w.update();
    return frame < WINDOW + 8 || this.waves.some((w) => w.activeEmitters > 0);
  }

  view(): NonNullable<BattleView['opening']> {
    const back = this.frame >= SCENE_BACK;
    return {
      color: back ? this.to : blend(this.from, this.to, fade(this.frame, OUT)),
      amount: back ? 16 - fade(this.frame, SCENE_BACK) : 16,
      white: this.to === WHITE,
      particles: this.particles,
      textures: this.waves.map((w) => w.textures),
      window: 16 - fade(this.frame, WINDOW),
    };
  }
}
