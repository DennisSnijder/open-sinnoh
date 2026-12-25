import * as THREE from 'three';
import { fieldOutputs, translucentId } from '../composite.ts';
import type { SceneLamp } from './lamp-light.ts';
import { nightAt, sunDirection } from './time.ts';

/** A character that casts a shadow (actors.ts `casters`). */
export interface Caster {
  key: string;
  /** Its sprite's texture, showing its frame. */
  texture: THREE.Texture;
  /** Where it stands (world) and its frame's size. */
  at: THREE.Vector3;
  size: number;
  visible: boolean;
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
/** The feet stand this far in front of the sprite's place, where the frame's empty rows end. */
const FEET = 5;
/** A ground step the shadow does not climb (world units). */
const STEP = 10;
/** No DS translucent polygon of the field uses this ID: shadows that cross darken the ground once (composite.ts). */
const POLYGON_ID = 62;

/** Shadows at an hour under the open sky, without lamps. */
export function fallAt(hour: number): Fall {
  const night = nightAt(hour);
  const sun = sunDirection(hour);
  const flat = Math.hypot(sun.x, sun.z);
  const long = THREE.MathUtils.clamp((flat / Math.max(0.05, sun.y)) * 0.7, SHORTEST, LONGEST);
  const away = new THREE.Vector2(-sun.x, -sun.z).multiplyScalar(long / flat);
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
 * How much of a fall shows, 0..1: at noon, or before a lamp to the south, it lies behind its own character, and midway
 * between two lamps it has no way to fall. There the round shadow is better.
 */
export function shows({ away }: Fall): number {
  return THREE.MathUtils.smoothstep(Math.abs(away.x) + Math.max(0, away.y, -away.y - 1.2), 0.15, 0.4);
}

interface Cast {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  dark: { value: number };
  away: THREE.Vector2;
}

/** Characters' shadows in their own shape: the sprite's frame laid on the ground, away from the sun, the moon or the lamps. */
export class CastShadows {
  private readonly casts = new Map<string, Cast>();
  private readonly group = new THREE.Group();

  /** Places the shadows in the field's `scene`; `fall` gives each character's, `ground` the height at a place near `y`. */
  update(scene: THREE.Scene, casters: readonly Caster[], fall: (at: THREE.Vector3) => Fall, ground: (x: number, z: number, y: number) => number): void {
    if (this.group.parent !== scene) scene.add(this.group);
    const seen = new Set<string>();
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
      cast.dark.value = alpha;
      cast.mesh.visible = c.visible && alpha > FAINT;
      if (!cast.mesh.visible) continue;
      c.round.visible = false;
      lay(cast.mesh.geometry.attributes.position as THREE.BufferAttribute, c, cast.away, ground);
    }
    for (const [key, cast] of this.casts) if (!seen.has(key)) this.drop(key, cast);
  }

  private cast(map: THREE.Texture, away: THREE.Vector2): Cast {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const dark = { value: 0 };
    const material = new THREE.MeshBasicMaterial({ map, color: 0x05060f, transparent: true, alphaTest: 0.5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40 });
    // The darkness goes in after the alpha test, which the sprite's own alpha takes.
    material.onBeforeCompile = (s) => {
      s.uniforms.uDark = dark;
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uDark;\nvoid main() {').replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n  diffuseColor.a = uDark;');
    };
    material.customProgramCacheKey = () => 'cast-shadow';
    const mesh = new THREE.Mesh(geometry, translucentId(fieldOutputs(material, { polygonId: POLYGON_ID, fog: true }), POLYGON_ID));
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return { mesh, dark, away: away.clone() };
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

/** The frame's corners on the ground: its foot line across the light under the feet, its head line `away` from it. */
function lay(corners: THREE.BufferAttribute, c: Caster, away: THREE.Vector2, ground: (x: number, z: number, y: number) => number): void {
  const half = c.size / 2;
  const long = Math.max(0.01, away.length());
  const wx = (Math.abs(away.y) / long) * half;
  // Straight to the side the line would stand on end, and the frame be a thread: it keeps some width.
  const wz = THREE.MathUtils.clamp((((away.y > 0 ? -1 : 1) * away.x) / long) * half, -half * 0.8, half * 0.8);
  const corner = (i: number, x: number, z: number) => {
    const [px, pz] = [c.at.x + x, c.at.z + FEET + z];
    const y = ground(px, pz, c.at.y);
    corners.setXYZ(i, px, (Math.abs(y - c.at.y) < STEP ? y : c.at.y) + 0.4, pz);
  };
  const [ax, az] = [away.x * c.size, away.y * c.size];
  corner(0, -wx, -wz);
  corner(1, wx, wz);
  corner(2, wx + ax, wz + az);
  corner(3, -wx + ax, -wz + az);
  corners.needsUpdate = true;
}
