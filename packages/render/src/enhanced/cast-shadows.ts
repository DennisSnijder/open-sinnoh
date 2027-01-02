import * as THREE from 'three';
import type { Footing } from '../billboard.ts';
import { fieldOutputs } from '../composite.ts';
import { underActors } from '../draw-order.ts';
import { patch } from '../patch.ts';
import type { SceneLamp } from './lamp-light.ts';
import { nightAt, sunDirection } from './time.ts';

/** A character that casts a shadow (actors.ts `casters`). */
export interface Caster {
  key: string;
  /** Its sprite's texture, showing its frame. */
  texture: THREE.Texture;
  /** Where it stands (world), its frame's size and what the frame stands on. */
  at: THREE.Vector3;
  size: number;
  footing: Footing;
  /** The ground its drawn feet touch in the picture (billboard.ts `feetOnGround`). */
  feet: THREE.Vector3;
  visible: boolean;
  /** How much of it shows, 0–1. */
  fade: number;
  /** The DS's round shadow under it. */
  round: THREE.Object3D;
}

/** Which way a shadow falls (x, z), as long as it is in heights of the sprite, and how dark it is. */
export interface Fall {
  away: THREE.Vector2;
  alpha: number;
}

/** The longest and shortest shadow, in heights of the sprite. */
const LONGEST = 1.7;
const SHORTEST = 0.45;
const DARK = { sun: 0.34, moon: 0.2, lamp: 0.46 } as const;
/** The moon stands high in the south-west. */
const MOON = new THREE.Vector2(0.42, -0.42);
/** Under this a shadow in its own shape is not worth drawing: the round one stays. */
const FAINT = 0.1;
/** The farthest a foot's shadow may lie south or north of the foot (world units). */
const SPREAD = 3;
/** A shadow that has turned this near to its light's way (heights of the sprite) stands. */
const SETTLED = 1e-6;
/** Over the ground, clear of the kerbs and paving that maps lay on it (world units). */
const LIFT = 1.2;
/** A ground step the shadow does not climb (world units). */
const STEP = 10;
/** The ground between the feet and a corner is looked at this often, and rises no more than this from one place to the next: more is a bank, not a slope. */
const PACE = 4;
const BANK = 6;

/**
 * A shadow of the sun falls at least this far to its side (heights of the sprite): to the north it lies behind its own
 * character, hardly seen from nine to three. It changes sides at noon, over this long before and after (hours).
 */
const ASIDE = 0.7;
const TURN = 0.1;

/** Shadows at an hour under the open sky, without lamps. */
export function fallAt(hour: number): Fall {
  const night = nightAt(hour);
  const sun = sunDirection(hour);
  const flat = Math.hypot(sun.x, sun.z);
  const long = THREE.MathUtils.clamp((flat / Math.max(0.05, sun.y)) * 0.7, SHORTEST, LONGEST);
  const away = new THREE.Vector2(-sun.x, -sun.z).multiplyScalar(long / flat);
  if (Math.abs(away.x) < ASIDE) away.x = ASIDE * THREE.MathUtils.clamp((hour - 12) / TURN, -1, 1);
  return { away: away.lerp(MOON, night), alpha: DARK.sun * (1 - night) + DARK.moon * night };
}

/** The fall with the lamps near a character. */
export function fallByLamps(at: THREE.Vector3, sky: Fall, lamps: readonly SceneLamp[], night: number): Fall {
  const sum = new THREE.Vector2();
  let lit = 0;
  for (const l of lamps) {
    const [dx, dz] = [at.x - l.at.x, at.z - l.at.z];
    const flat = Math.hypot(dx, dz);
    const far = Math.hypot(flat, (at.y - l.at.y) * 0.6) / l.radius;
    if (far >= 1 || (l.facing.lengthSq() > 0 && dx * l.facing.x + dz * l.facing.y < 0)) continue;
    const w = (1 - far) ** 2 * Math.max(l.color.r, l.color.g, l.color.b);
    const long = Math.min(LONGEST, SHORTEST + flat / 45);
    sum.x += (dx / Math.max(6, flat)) * long * w;
    sum.y += (dz / Math.max(6, flat)) * long * w;
    lit += w;
  }
  if (!lit) return sky;
  const k = Math.min(1, lit * 3) * night;
  return { away: sky.away.clone().lerp(sum.divideScalar(lit), k), alpha: sky.alpha + (DARK.lamp - sky.alpha) * k };
}

/**
 * How much of a fall shows, 0..1: as noon strikes, or before a lamp to the south, it lies behind its own character, and midway
 * between two lamps it has no way to fall. There the round shadow is better.
 */
export function shows({ away }: Fall): number {
  return THREE.MathUtils.smoothstep(Math.abs(away.x) + Math.max(0, away.y, -away.y - 1.2), 0.15, 0.4);
}

interface Cast {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  dark: { value: number };
  rows: { value: number };
  away: THREE.Vector2;
}

/** Characters' shadows in their own shape: the sprite's frame laid on the ground, away from the sun, the moon or the lamps. */
export class CastShadows {
  private readonly casts = new Map<string, Cast>();
  private readonly group = new THREE.Group();
  /** What the last `update` laid out, in values that are the same as long as the shadows are; their characters are the actors'. */
  readonly drawnAs: unknown[] = [];

  /** Places the shadows in the field's `scene`; `fall` gives each character's, `ground` the height at a place near `y`. */
  update(scene: THREE.Scene, casters: readonly Caster[], fall: (at: THREE.Vector3) => Fall, ground: (x: number, z: number, y: number) => number): void {
    if (this.group.parent !== scene) scene.add(this.group);
    const seen = new Set<string>();
    this.drawnAs.length = 0;
    for (const c of casters) {
      seen.add(c.key);
      let cast = this.casts.get(c.key);
      if (cast && cast.mesh.material.map !== c.texture) {
        this.drop(c.key, cast);
        cast = undefined;
      }
      const f = fall(c.at);
      const { away } = f;
      const alpha = f.alpha * shows(f);
      if (!cast) this.casts.set(c.key, (cast = this.cast(c.texture, away)));
      cast.away.lerp(away, 0.18);
      if (cast.away.distanceTo(away) < SETTLED) cast.away.copy(away);
      // A short one is squashed to a lump: it stays faint.
      cast.dark.value = alpha * THREE.MathUtils.mapLinear(Math.min(1.2, cast.away.length()), 0, 1.2, 0.45, 1) * c.fade;
      cast.mesh.visible = c.visible && alpha > FAINT;
      if (!cast.mesh.visible) continue;
      c.round.visible = false;
      cast.rows.value = c.size;
      this.drawnAs.push(cast, cast.away.x, cast.away.y, cast.dark.value);
      lay(cast.mesh.geometry.attributes.position as THREE.BufferAttribute, c, cast.away, ground);
    }
    for (const [key, cast] of this.casts) if (!seen.has(key)) this.drop(key, cast);
  }

  /** A shadow, for the programs asked for ahead (programs.ts). */
  static rehearsal(): THREE.Object3D {
    return new CastShadows().cast(new THREE.Texture(), new THREE.Vector2()).mesh;
  }

  private cast(map: THREE.Texture, away: THREE.Vector2): Cast {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const dark = { value: 0 };
    const rows = { value: 1 };
    const material = new THREE.MeshBasicMaterial({ map, color: 0x05060f, transparent: true, alphaTest: 0.5, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40 });
    // The darkness goes in after the alpha test, which the sprite's own alpha takes: darkest at the feet, row by row
    // lighter toward the head.
    material.onBeforeCompile = (s) => {
      s.uniforms.uDark = dark;
      s.uniforms.uRows = rows;
      s.vertexShader = patch(s.vertexShader, 'void main() {', 'varying float vUp;\nvoid main() {\n  vUp = uv.y;');
      s.fragmentShader = patch(patch(s.fragmentShader, 'void main() {', 'uniform float uDark, uRows;\nvarying float vUp;\nvoid main() {'), '#include <alphatest_fragment>', '#include <alphatest_fragment>\n  diffuseColor.a = uDark * mix(1.0, 0.45, floor(vUp * uRows) / uRows);');
    };
    material.customProgramCacheKey = () => 'cast-shadow';
    const mesh = new THREE.Mesh(geometry, underActors(fieldOutputs(material, { polygonId: 0, fog: true })));
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, dark, rows, away: away.clone() };
  }

  private drop(key: string, cast: Cast): void {
    this.group.remove(cast.mesh);
    cast.mesh.geometry.dispose();
    cast.mesh.material.dispose();
    this.casts.delete(key);
  }

  dispose(): void {
    for (const [key, cast] of this.casts) this.drop(key, cast);
    this.group.removeFromParent();
  }
}

/** The ground from `at` to a place steps up or down on the way. */
function bank(at: THREE.Vector3, x: number, z: number, ground: (x: number, z: number, y: number) => number): boolean {
  const paces = Math.ceil(Math.hypot(x - at.x, z - at.z) / PACE);
  let last = at.y;
  for (let i = 1; i <= paces; i++) {
    const y = ground(at.x + ((x - at.x) * i) / paces, at.z + ((z - at.z) * i) / paces, last);
    if (Math.abs(y - last) > BANK) return true;
    last = y;
  }
  return false;
}

/** The frame's corners on the ground: its first filled row across the light under the feet, its head line `away` from it. */
export function lay(corners: THREE.BufferAttribute, c: Caster, away: THREE.Vector2, ground: (x: number, z: number, y: number) => number): void {
  const half = c.size / 2;
  const long = Math.max(0.01, away.length());
  const wx = (Math.abs(away.y) / long) * half;
  // The line turns with the light only so far that no foot or wheel leaves its shadow.
  const turn = half * Math.min(0.8, SPREAD / c.footing.reach);
  const wz = THREE.MathUtils.clamp((((away.y > 0 ? -1 : 1) * away.x) / long) * half, -turn, turn);
  const corner = (i: number, x: number, z: number) => {
    const [px, pz] = [c.feet.x - away.x * c.footing.empty + x, c.feet.z - away.y * c.footing.empty + z];
    const y = ground(px, pz, c.at.y);
    const off = Math.abs(y - c.at.y);
    // Over a bank it goes on flat: bent down to the water, the whole of it sank into the shore but for a few dark flecks.
    corners.setXYZ(i, px, (off <= BANK || (off < STEP && !bank(c.at, px, pz, ground)) ? y : c.at.y) + LIFT, pz);
  };
  const [ax, az] = [away.x * c.size, away.y * c.size];
  corner(0, -wx, -wz);
  corner(1, wx, wz);
  corner(2, wx + ax, wz + az);
  corner(3, -wx + ax, -wz + az);
  corners.needsUpdate = true;
}
