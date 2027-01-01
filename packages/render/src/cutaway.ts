import * as THREE from 'three';
import { BILLBOARD_LEAN } from './billboard.ts';
import { clearFieldTarget, fieldTarget } from './field-target.ts';

/**
 * The angled camera's cutaway (enhanced visuals, enhanced/config.ts): it looks down less steeply than the DS camera,
 * so a tree's canopy, a roof or a ledge stands between the camera and a character that the DS shows. Over the player, and
 * over whoever else it hides (sight.ts), the field is seen through what is in the way: the field is drawn once more, only
 * as large as the hole and without the land in the way, and laid over the picture with a soft edge.
 *
 * A cliff is a shell: it has no ground under it, and many a ledge ends where the DS camera no longer sees it. A pixel that
 * shows nothing in the hole's picture stays as it was: the character stands before the rock then, and not before the void.
 */

/**
 * What the hole's picture leaves out of map and prop parts (Materials.convert): the pixels nearer than these planes
 * (`cutPlanes`, `cutAt`), each a window depth over the drawing buffer's pixels (x, y, and at the corner). `OFF` outside that
 * picture.
 */
export const CUTAWAY = { value: Array.from({ length: 4 }, () => new THREE.Vector3()) };
const OFF = new THREE.Vector3(0, 0, -1);
for (const plane of CUTAWAY.value) plane.copy(OFF);

export const CUTAWAY_UNIFORM = 'uniform vec3 uCutaway[4];\n';
export const CUTAWAY_GLSL = /* glsl */ `
  vec3 cutawayAt = vec3(gl_FragCoord.xy, 1.0);
  if (gl_FragCoord.z < max(min(dot(uCutaway[0], cutawayAt), min(dot(uCutaway[1], cutawayAt), dot(uCutaway[2], cutawayAt))), dot(uCutaway[3], cutawayAt))) discard;`;
/** How near a pixel must be to be cut, by its planes' depths there (or distances along a ray): as the shader has it. */
export const cutAt = ([lean, upright, head, deck = -Infinity]: readonly number[]): number => Math.max(Math.min(lean!, upright!, head!), deck);

/** What is no nearer the camera than a character's head, at most so high over its feet (world units), stays: the ground before it, a fence, a rock. They hide its feet on the DS too. */
const HEAD = 24;
/** How far the hole is clear past the sprite, and how far its edge is soft from there (world units). */
const CLEAR = 2;
const SOFT = 7;

/** The rows and half the width of what is drawn in a sprite's frame (world units: its pixels), from its bottom edge. */
export interface Figure {
  low: number;
  top: number;
  half: number;
}

/**
 * A character the hole shows: its billboard's anchor (world), its figure and its depth lift (`slopeDepthLift`), and how far
 * north of the anchor its depth stands upright: `BILLBOARD_BACK`, or 0 for a model, whose anchor is its front.
 * `ceiling`: the height its sprite is drawn under (actors.ts coverActor), none past everything.
 * `feet` stays on the ground where the sprite sinks into mud or snow: the hole must not open in what it sank into.
 */
export interface Standing {
  feet: THREE.Vector3;
  figure: Figure;
  lift: THREE.Vector3;
  back: number;
  ceiling: number;
}

/** `open`: how far, 0 to 1. */
export interface Hole extends Standing {
  open: number;
}

/** A plane in the world. */
export type Plane = readonly [normal: THREE.Vector3, point: THREE.Vector3];

/** The planes a character takes its depth from (billboard.ts), whichever is the nearer. */
export const spritePlanes = ({ feet, lift, back }: Omit<Standing, 'figure' | 'ceiling'>): Plane[] => [
  [new THREE.Vector3(0, BILLBOARD_LEAN, 1), feet.clone().add(lift)],
  [new THREE.Vector3(0, 0, 1), feet.clone().setZ(feet.z - back)],
];

/**
 * The planes a character's hole is cut to, for a camera whose picture faces `facing`: its sprite's, and the depth of its
 * head. On a stair down to the north the lift brings that over the landing, which is the ground at its feet and has nothing
 * under it to show. Under a deck, the fourth is where the sprite is drawn no higher than (billboard.ts): the deck may be lower
 * than its head (Cycling Road), and all above it goes.
 */
export function cutPlanes(standing: Standing, facing: THREE.Vector3): Plane[] {
  const head = standing.feet.clone().add(standing.lift);
  head.y += Math.min(HEAD, standing.figure.top);
  const planes: Plane[] = [...spritePlanes(standing), [facing, head]];
  if (standing.ceiling < Infinity) planes.push([new THREE.Vector3(0, 1, 0), standing.feet.clone().setY(standing.ceiling)]);
  return planes;
}

/** A world plane as `CUTAWAY` has it, for `camera` drawing into a `width`×`height` buffer. */
export function windowPlane([normal, point]: Plane, camera: THREE.Camera, width: number, height: number, out: THREE.Vector3): THREE.Vector3 {
  const toWorld = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
  const p = new THREE.Vector4(normal.x, normal.y, normal.z, -normal.dot(point)).applyMatrix4(toWorld.transpose());
  return out.set(-p.x / p.z / width, -p.y / p.z / height, 0.5 - (0.5 * (p.w - p.x - p.y)) / p.z);
}

/** The hole over a figure (world units, over its feet): its middle, how far it is clear, and how far its edge ends. */
export function holeOver({ low, top, half }: Figure): { middle: number; clear: number; radius: number } {
  const middle = (low + top) / 2;
  const clear = Math.max(half, middle - low) + CLEAR;
  return { middle, clear, radius: clear + SOFT };
}

/** The hole on the screen: its middle and its radius to the end of its edge, in pixels, and the clear part of that radius. */
export function holeOnScreen({ feet, figure }: Standing, camera: THREE.Camera, width: number, height: number): { x: number; y: number; radius: number; clear: number } {
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const at = (rows: number) => {
    const p = feet.clone().addScaledVector(up, rows).project(camera);
    return new THREE.Vector2((p.x * 0.5 + 0.5) * width, (p.y * 0.5 + 0.5) * height);
  };
  const { middle, clear, radius } = holeOver(figure);
  const { x, y } = at(middle);
  return { x, y, radius: at(middle + radius).distanceTo(at(middle)), clear: clear / radius };
}

const VERTEX = /* glsl */ `
uniform vec4 uRect;
void main() {
  gl_Position = vec4(uRect.xy + position.xy * uRect.zw, 0.0, 1.0);
}`;

/** The picture's edge blends the colours; its middle also takes over what the composite and the enhanced visuals read. */
const FRAGMENT = /* glsl */ `
precision highp float;
layout(location = 0) out highp vec4 outColor;
layout(location = 1) out highp vec4 outField;
uniform sampler2D tColor;
uniform sampler2D tField;
uniform highp sampler2D tDepth;
uniform vec2 uCorner;
uniform vec4 uHole;
uniform float uOpen;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy - uCorner);
  vec4 color = texelFetch(tColor, at, 0);
  float there = uOpen * (1.0 - smoothstep(uHole.w, 1.0, distance(gl_FragCoord.xy, uHole.xy) / uHole.z));
  // Below 1: nothing is there, or a shadow on nothing.
  if (color.a < 0.99 || there <= 0.0) discard;
  outColor = vec4(color.rgb, there);
#ifdef MIDDLE
  if (there < 0.5) discard;
  vec4 field = texelFetch(tField, at, 0);
  // Land carries the mark that the composite's edge marking reads; a character keeps its own.
  outField = vec4(field.rg, field.b > 0.0 ? field.b : 1.0, 1.0);
  gl_FragDepth = texelFetch(tDepth, at, 0).r;
#else
  if (there >= 0.5) discard;
  outField = vec4(0.0);
#endif
}`;

export class Cutaway {
  private readonly picture = fieldTarget();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly uniforms = {
    tColor: { value: this.picture.textures[0]! },
    tField: { value: this.picture.textures[1]! },
    tDepth: { value: this.picture.depthTexture! },
    uCorner: { value: new THREE.Vector2() },
    uRect: { value: new THREE.Vector4() },
    uHole: { value: new THREE.Vector4() },
    uOpen: { value: 0 },
  };

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 2);
    for (const middle of [false, true]) {
      const material = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, transparent: true, depthTest: middle, depthFunc: THREE.AlwaysDepth, depthWrite: middle,
        ...(middle ? { defines: { MIDDLE: 1 } } : {}),
      });
      const mesh = new THREE.Mesh(quad, material);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    }
  }

  /** What it draws with, for the programs asked for ahead (programs.ts). */
  get quads(): THREE.Object3D[] {
    return [...this.scene.children];
  }

  /** Frees the scratch target while keeping the rehearsed materials alive (programs.ts). */
  disposePicture(): void {
    this.picture.dispose();
  }

  /** Opens the holes in the field `camera` has just drawn into `into`. */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, into: THREE.WebGLRenderTarget, holes: readonly Hole[]): void {
    const { width, height } = into;
    const depth = (h: Hole) => h.feet.distanceToSquared(camera.position);
    // What a farther hole shows has less in the way than a nearer one's, so it goes over it where they meet.
    const order = [...holes].sort((a, b) => depth(a) - depth(b));
    // The scene is as it was drawn a moment ago.
    scene.matrixWorldAutoUpdate = false;
    for (const hole of order) {
      const { x, y, radius, clear } = holeOnScreen(hole, camera, width, height);
      const side = 2 * Math.ceil(radius);
      const [left, bottom] = [Math.round(x - side / 2), Math.round(y - side / 2)];
      if (left >= width || bottom >= height || left + side <= 0 || bottom + side <= 0) continue;
      if (this.picture.width < side) this.picture.setSize(side, side);
      this.picture.viewport.set(0, 0, side, side);
      this.picture.scissor.set(0, 0, side, side);
      this.picture.scissorTest = true;
      camera.setViewOffset(width, height, left, height - bottom - side, side, side);
      const planes = cutPlanes(hole, new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2));
      CUTAWAY.value.forEach((plane, i) => (planes[i] ? windowPlane(planes[i], camera, side, side, plane) : plane.copy(OFF)));
      clearFieldTarget(renderer, this.picture);
      renderer.render(scene, camera);
      camera.clearViewOffset();
      this.uniforms.uCorner.value.set(left, bottom);
      this.uniforms.uRect.value.set((2 * left + side) / width - 1, (2 * bottom + side) / height - 1, side / width, side / height);
      this.uniforms.uHole.value.set(x, y, radius, clear);
      this.uniforms.uOpen.value = hole.open;
      renderer.setRenderTarget(into);
      renderer.render(this.scene, this.camera);
    }
    for (const plane of CUTAWAY.value) plane.copy(OFF);
    scene.matrixWorldAutoUpdate = true;
  }

  dispose(): void {
    this.picture.dispose();
    for (const mesh of this.scene.children as THREE.Mesh[]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}
