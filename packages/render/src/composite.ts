import * as THREE from 'three';
import { disposeTree } from './assets.ts';
import { CUTAWAY, CUTAWAY_GLSL, CUTAWAY_UNIFORM } from './cutaway.ts';
import { fieldTarget } from './field-target.ts';
import { AS_IT_STANDS, DS_NEARER } from './draw-order.ts';
import { BED_GLSL, BED_SHIFT, WATER, type Water } from './water.ts';
import type { Weather } from '@opensinnoh/contracts';
import { patch } from './patch.ts';

/**
 * The DS 3D engine's per-pixel passes after rasterising (GBATEK "DS 3D Rear-Plane", "Edge Marking",
 * "Fog"), done as a full-screen pass over a two-target render: colour, and per pixel the polygon ID of its
 * last opaque polygon and its fog flag (`fieldOutputs`), plus depth. The fog flag is the second target's
 * alpha: an opaque polygon writes its own; a translucent one keeps it, except a light (`fogClearing`), which
 * clears it like a DS translucent polygon without fog (GBATEK "DS 3D Fog": the flag is ANDed).
 *
 * - Edge marking: a pixel whose polygon ID differs from a neighbour's, and which is in front of that
 *   neighbour, takes the edge colour `edgeColors[id >> 3]` (Platinum field: area_data.c tables). The
 *   neighbour distance is one DS pixel at the current scale, so the line is one DS pixel wide on the
 *   near polygon. The field also has anti-aliasing on (Easy3D_SetupEngine: G3X_AntiAlias(TRUE)), which
 *   draws edge-marked pixels translucent (GBATEK "Anti-Aliasing": "alpha=16 or so"; melonDS sets their
 *   coverage to 0x10): the edge colour is blended 17/32 over the pixel below it, the far polygon
 *   (`edgePixel`). Against the rear plane (alpha 0) it is not blended.
 * - Fog: on pixels whose polygon has the fog flag, the 15-bit depth (the DS's Z-buffer depth: window
 *   depth × 0x7FFF, which matches because the camera uses the DS projection) indexes the 32-entry
 *   density table from `offset` in steps of 0x400 >> slope, interpolated linearly; colour = mix(pixel,
 *   fog colour, density / 128), with 127 counted as 128.
 */

/** Fog density 0..128 at a 15-bit depth (the shader's formula; exported for tests). */
export function fogDensity(depth: number, fog: NonNullable<Weather['fog']>): number {
  const step = 0x400 >> fog.slope;
  const t = (depth - fog.offset) / step;
  const d = fog.densities;
  let v: number;
  if (t <= 0) v = d[0]!;
  else if (t >= 31) v = d[31]!;
  else {
    const i = Math.floor(t);
    v = d[i]! + (d[i + 1]! - d[i]!) * (t - i);
  }
  return v >= 127 ? 128 : v;
}

/**
 * Fog under the enhanced angled camera (enhanced/): its depth buffer is not the DS projection's, so the fog reads
 * linear view depth instead, moved by `shift` (the DS camera's distance to the target less this camera's: the player
 * stands in the same fog as under the DS camera) and mapped back through the DS camera's near and far planes to the
 * window depth the density table is indexed by. A zone's fog camera (`Zone.fogCamera`) reads it the same way, with that
 * camera as the DS camera.
 */
export interface LinearFog {
  /** The drawing camera's planes. */
  near: number;
  far: number;
  /** The DS camera's planes. */
  dsNear: number;
  dsFar: number;
  shift: number;
  /** Both cameras are orthographic: window depth is linear already. */
  flat?: boolean;
  /** Where there is no land takes no fog, as the DS's rear plane does not: a room's dark stays dark. */
  bareRear?: boolean;
  /**
   * For a weather whose clear rear plane shows a layer (Route 206's haze), whose white fog starts about where the DS's
   * picture ends: a taller or an angled picture was white at the top, at night too. The angled camera's ground takes no more
   * fog than at this view depth, the one at the top of the DS's own picture.
   */
  reach?: number;
  /** The same for a taller picture of the DS's own camera: past the DS's top row, land takes the fog that land as high has in that row. */
  above?: Rows;
}

/** A taller picture of the DS's camera: how many times as tall, and the tangents of half the DS's FOV and of how far it looks down. */
export interface Rows {
  tall: number;
  half: number;
  down: number;
}

/** How much farther land at `row` (-1 the picture's bottom, 1 its top) is than land as high in the DS's top row, inverted; 1 inside the DS's picture. */
const rowScale = ({ tall, half, down }: Rows, row: number): number => (down - Math.max(row * tall, 1) * half) / (down - half);

/** The view depth of the ground at the top of the picture of a camera that looks down by `pitch`, infinite over the horizon. */
export function topDepth(distance: number, pitch: number, fovY: number): number {
  const p = (Math.abs(pitch) * Math.PI) / 180;
  const half = (fovY / 2) * (Math.PI / 180);
  return p > half ? (distance * Math.sin(p) * Math.cos(half)) / Math.sin(p - half) : Infinity;
}

/** The DS window depth (0..1) linear fog gives a drawn window depth (the shader's formula; exported for tests). */
export function linearFogDepth(depth: number, l: LinearFog, row = 0): number {
  if (l.flat) return Math.min(1, Math.max(0, (l.near + depth * (l.far - l.near) + l.shift - l.dsNear) / (l.dsFar - l.dsNear)));
  const z = Math.min(((l.near * l.far) / (l.far - depth * (l.far - l.near)) + l.shift) * (l.above ? rowScale(l.above, row) : 1), l.reach ?? Infinity);
  return Math.min(1, Math.max(0, (l.dsFar * (z - l.dsNear)) / (z * (l.dsFar - l.dsNear))));
}

/** Coverage the DS anti-aliasing gives an edge-marked pixel, +1 as the blend uses it (melonDS: 0x10 + 1, of 32). */
export const EDGE_COVERAGE = 17;

/**
 * An edge-marked pixel's colour (0..1 RGB, after fog): the edge colour blended over the pixel below at
 * `EDGE_COVERAGE`/32, or the edge colour alone against the rear plane (null: alpha 0, not blended).
 * The shader's formula; exported for tests.
 */
export function edgePixel(edge: readonly number[], below: readonly number[] | null): [number, number, number] {
  const c = (i: number) => (below ? (edge[i]! * EDGE_COVERAGE + below[i]! * (32 - EDGE_COVERAGE)) / 32 : edge[i]!);
  return [c(0), c(1), c(2)];
}

/** A DS RGB555 component (0..31) as the screen shows it, 0..1 (the 5→8-bit expansion textures use: c<<3 | c>>2). */
export const rgb5 = (c: number) => ((c << 3) | (c >> 2)) / 255;

/** One kind of water in the second target's green. */
export const WATER_STEP = 1 / 8;

/** Per-material outputs the composite reads: polygon ID (0–63) and the fog flag. */
export interface FieldOutput {
  polygonId: number;
  fog: boolean;
  /**
   * Which pixels of a texture with per-texel alpha (DS a3i5/a5i3) the material draws (`dsPixelAlpha`):
   * `opaque` its alpha-31 texels, `blend` the others. Absent: the material's own alpha test.
   */
  texels?: 'opaque' | 'blend';
  /** A character: its fog flag is `actorsFogged`'s, shared by all of them. */
  actor?: boolean;
  /** With `actor`: it is blended for now (actors.ts `fade`) and leaves the pixels under it theirs. */
  fading?: boolean;
  /** With `actor`: the '!' or a bubble over one, whose fog flag is its own. */
  mark?: boolean;
  /** Map and prop parts, not characters and signs: left out of what the angled camera's cutaway shows where they hide a character (cutaway.ts). */
  cutaway?: boolean;
  /** Drawn `DS_NEARER` nearer in depth (draw-order.ts), or this much. */
  nearer?: boolean | { value: number };
  /** A square turned to the camera: where that is nearer, in the depth of an upright plane at this z (`STANDING_GLSL`). */
  standing?: { value: number };
  /** Water, for the enhanced visuals (green, in `WATER_STEP`s); a pond's bed also moves under the angled camera (water.ts). */
  water?: Water;
}

/** What marks a character in the field's second target, for the enhanced visuals (blue; land seen through the cutaway is 1 there). */
export const ACTOR_MARK = 0.25;
/** Every character's outputs: polygon ID 0, the mark, the fog flag on unless a map feature keeps them clear of its fog. */
const ACTOR_FIELD_ID = new THREE.Vector4(0, 0, ACTOR_MARK, 1);
/** A character that fades. */
const FADING_FIELD_ID = new THREE.Vector4(0, 0, 0, 0);
/** The same of every '!' and bubble. */
const MARK_FIELD_ID = ACTOR_FIELD_ID.clone();
export function actorsFogged(actors: boolean, marks: boolean): void {
  ACTOR_FIELD_ID.w = actors ? 1 : 0;
  MARK_FIELD_ID.w = marks ? 1 : 0;
}

/**
 * DS pixel alpha (GBATEK "DS 3D Texture Blending", "DS 3D Alpha Blending"): texel and polygon alpha (5 bits) combine
 * as ((texel + 1) × (polygon + 1) − 1) / 32. Alpha 0 is not drawn; alpha 31 is an opaque pixel; alpha 1..30 blends
 * as (new × (alpha + 1) + old × (31 − alpha)) / 32, so the blend factor is (alpha + 1) / 32. `opaque` keeps the
 * alpha-31 pixels, `blend` the alpha 1..30 ones. Exported for tests.
 */
export function dsPixelAlpha(texel: number, polygon: number): number {
  return Math.floor(((texel + 1) * (polygon + 1) - 1) / 32);
}

/** `FieldOutput.texels` as the shader reads it. */
const TEXELS = { all: 0, opaque: 1, blend: 2 } as const;
const TEXEL_ALPHA = /* glsl */ `
  if (uTexels == ${TEXELS.opaque} && diffuseColor.a < opacity * (254.5 / 255.0)) discard;
  if (uTexels == ${TEXELS.blend}) {
    float dsPolygonAlpha = floor(opacity * 31.0 + 0.5);
    float dsTexelAlpha = opacity > 0.0 ? floor(diffuseColor.a / opacity * 31.0 + 0.5) : 0.0;
    float dsAlpha = floor(((dsTexelAlpha + 1.0) * (dsPolygonAlpha + 1.0) - 1.0) / 32.0);
    if (dsAlpha < 0.5 || dsAlpha > 30.5) discard;
    diffuseColor.a = (dsAlpha + 1.0) / 32.0;
  }`;

/** No hole, and a bed that stays: what the materials without them read. */
const NO_CUTAWAY = { value: CUTAWAY.value.map((plane) => plane.clone()) };
const NO_SHIFT = { value: new THREE.Vector2() };
/** Everything else. */
const NOT_STANDING = { value: -1e6 };
/**
 * A square turned to the camera is as deep as its middle all over, but a character's upper part is drawn as if it stood
 * (billboard.ts): a puff around one would cover its feet only. Each corner takes the depth at which its view ray meets
 * the plane z = uStanding, if that is nearer.
 */
const STANDING_GLSL = /* glsl */ `
	if ( uStanding > -1e5 ) {
		vec3 n = ( viewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz;
		float away = dot( n, ( viewMatrix * vec4( 0.0, 0.0, uStanding, 1.0 ) ).xyz - mvPosition.xyz );
		vec3 stood = mvPosition.xyz + ( isOrthographic ? vec3( 0.0, 0.0, away / n.z ) : mvPosition.xyz * ( away / dot( n, mvPosition.xyz ) ) );
		vec4 stoodClip = projectionMatrix * vec4( stood, 1.0 );
		gl_Position.z = min( gl_Position.z, stoodClip.z / stoodClip.w * gl_Position.w );
	}`;
/** Of a geometry without vertex colours (three.js reads this of any material). */
const DEFAULT_ATTRIBUTES = { color: [1, 1, 1] };
/** An alpha test that only a texel of alpha 0 fails, which no blend draws. */
const LEAST_ALPHA = 1e-5;

const write = (shader: string) => patch(shader, /}\s*$/, '\tpc_fragField = uFieldId;\n}\n');
const FIELD_OUT = 'layout(location = 1) out highp vec4 pc_fragField;\nuniform vec4 uFieldId;\n';

/** The one shader of the plain materials below, patched once. */
let plainShader: { vertexShader: string; fragmentShader: string } | null = null;
function plain(from: { vertexShader: string; fragmentShader: string }): { vertexShader: string; fragmentShader: string } {
  if (plainShader) return plainShader;
  const nearer = patch(from.vertexShader, '#include <project_vertex>', '#include <project_vertex>\n\tgl_Position.z += uNearer * projectionMatrix[2][2];' + STANDING_GLSL);
  const vertex = patch(nearer, 'void main() {', 'attribute vec4 color;\nvarying vec4 vFieldColor;\nuniform vec2 uBedShift;\nuniform float uNearer;\nuniform float uStanding;\nvoid main() {\n\tvFieldColor = color;');
  const colored = patch(from.fragmentShader, '#include <color_fragment>', '\tdiffuseColor *= vFieldColor;');
  const texels = patch(colored, '#include <alphatest_fragment>', `#include <alphatest_fragment>${TEXEL_ALPHA}`);
  const declared = patch(texels, 'void main() {', `${FIELD_OUT}varying vec4 vFieldColor;\nuniform int uTexels;\n${CUTAWAY_UNIFORM}void main() {${CUTAWAY_GLSL}`);
  return (plainShader = {
    vertexShader: patch(vertex, '#include <begin_vertex>', `#include <begin_vertex>${BED_GLSL}`),
    fragmentShader: write(declared),
  });
}

/**
 * Makes a scene material also write its polygon ID (red), water (green) and fog flag (alpha) to the second render target.
 * Translucent materials write alpha 0 there, so with blending the pixel keeps the ID and fog flag of
 * the opaque polygon under it (the DS keeps them for translucent pixels too).
 *
 * A MeshBasicMaterial without patches of its own (the map, props, models, effects) gets one shader whatever it draws:
 * vertex colours or none, `texels`, `cutaway` and `water` are its uniforms, not programs of their own. What is left (its
 * sides, a texture or none, blended or not) are the few programs `fieldPrograms` has ready before the first frame.
 */
export function fieldOutputs<M extends THREE.Material>(material: M, out: FieldOutput): M {
  // Kept in userData so a clone (which drops onBeforeCompile) can be given the same outputs.
  material.userData.fieldOutput = out;
  const id = () => ({ value: out.mark ? MARK_FIELD_ID : out.actor ? ACTOR_FIELD_ID : new THREE.Vector4(out.polygonId / 63, material.transparent ? 0 : (out.water ?? 0) * WATER_STEP, 0, material.transparent || !out.fog ? 0 : 1) });
  if (material instanceof THREE.MeshBasicMaterial && !Object.hasOwn(material, 'onBeforeCompile')) {
    material.vertexColors = false;
    if (material.transparent) material.alphaTest ||= LEAST_ALPHA;
    Object.assign(material, { defaultAttributeValues: DEFAULT_ATTRIBUTES });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uFieldId: id(), uTexels: { value: TEXELS[out.texels ?? 'all'] }, uBedShift: out.water === WATER.bed ? BED_SHIFT : NO_SHIFT, uCutaway: out.cutaway ? CUTAWAY : NO_CUTAWAY, uNearer: typeof out.nearer === 'object' ? out.nearer : out.nearer ? DS_NEARER : AS_IT_STANDS, uStanding: out.standing ?? NOT_STANDING });
      Object.assign(shader, plain(shader));
    };
    material.customProgramCacheKey = () => 'field';
    return material;
  }
  if (out.texels || out.cutaway || out.water || out.nearer || out.standing) throw new Error('render: only a plain material draws part of its texels, water, a cutaway, nearer or standing');
  const before = material.onBeforeCompile.bind(material);
  // Read now: three's default key is the text of `onBeforeCompile`, which is the function below for every material from
  // here on. Read later, a '!' drawn first gave the water's reflections its program, without their depth.
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms.uFieldId = out.actor && !out.mark ? { get value() { return out.fading ? FADING_FIELD_ID : ACTOR_FIELD_ID; } } : id();
    shader.fragmentShader = write(patch(shader.fragmentShader, 'void main() {', `${FIELD_OUT}void main() {`));
  };
  material.customProgramCacheKey = () => `${key}|field`;
  return material;
}

/**
 * A translucent material without fog that clears the fog flag of the pixels it draws (a texel the alpha test
 * keeps): colour blends by the texel's alpha; on the second target its alpha 0 keeps the polygon ID and the
 * alpha factor ZERO clears the flag. Hearthome Gym's light beams: the floor under them is drawn unfogged.
 */
export function fogClearing<M extends THREE.Material>(material: M): M {
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.ZeroFactor;
  return material;
}

const VERTEX = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out highp vec4 outColor;
uniform sampler2D tColor;
uniform sampler2D tField;
uniform sampler2D tDepth;
uniform vec2 uStep;
uniform int uStepPixels;
uniform bool uEdges;
uniform bool uShowIds;
uniform vec3 uEdgeColors[8];
uniform bool uFog;
uniform float uFogOffset;
uniform float uFogStep;
uniform float uDensity[32];
uniform vec3 uFogColor;
uniform bool uRearTransparent;
uniform vec3 uRear;
uniform float uFogAlpha;
uniform bool uLinearFog;
uniform bool uFogFlat;
uniform bool uFogRear;
uniform vec4 uFogPlanes;
uniform float uFogShift;
uniform float uFogReach;
uniform vec3 uFogAbove;
uniform float uWobble;

// A pixel's colour, and how much of it is there where the rear plane is clear: a translucent polygon alone over it is its
// own colour at its own alpha (GBATEK "DS 3D Alpha Blending": nothing is blended with a pixel of alpha 0).
vec4 fieldColor(vec2 at) {
  vec4 c = texture(tColor, at);
  if (!uRearTransparent) return vec4(c.rgb + uRear * (1.0 - c.a), 1.0);
  return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0);
}

int fieldId(vec4 field) { return int(field.r * 63.0 + 0.5); }

// LinearFog: x, y the drawing camera's near and far, z, w the DS camera's.
float linearFogDepth(float depth) {
  if (uFogFlat) return clamp((uFogPlanes.x + depth * (uFogPlanes.y - uFogPlanes.x) + uFogShift - uFogPlanes.z) / (uFogPlanes.w - uFogPlanes.z), 0.0, 1.0);
  float z = uFogPlanes.x * uFogPlanes.y / (uFogPlanes.y - depth * (uFogPlanes.y - uFogPlanes.x)) + uFogShift;
  if (uFogAbove.x > 1.0) z *= max(uFogAbove.z - max((vUv.y * 2.0 - 1.0) * uFogAbove.x, 1.0) * uFogAbove.y, 0.01) / (uFogAbove.z - uFogAbove.y);
  z = min(z, uFogReach);
  return clamp(uFogPlanes.w * (z - uFogPlanes.z) / (z * (uFogPlanes.w - uFogPlanes.z)), 0.0, 1.0);
}

float fogAmount(vec4 field, float depth) {
  if (!uFog) return 0.0;
  // The angled camera sees past the map where the DS camera never looks, and so does a big screen in a small room (a
  // zone's fog camera, Zone.fogCamera): the rear plane takes the fog's colour.
  if (uLinearFog && uFogRear && depth >= 1.0) return 1.0;
  if (field.a < 0.5) return 0.0;
  if (uLinearFog) depth = linearFogDepth(depth);
  float t = (depth * 32767.0 - uFogOffset) / uFogStep;
  float d;
  if (t <= 0.0) d = uDensity[0];
  else if (t >= 31.0) d = uDensity[31];
  else {
    int i = int(floor(t));
    d = mix(uDensity[i], uDensity[i + 1], t - float(i));
  }
  if (d >= 127.0) d = 128.0;
  return d / 128.0;
}

vec3 fogged(vec3 color, vec4 field, float depth) {
  return mix(color, uFogColor, fogAmount(field, depth));
}

// Whether the polygon of a pixel (at, id) is in front of the one it meets on the way to the next DS pixel, by steps of one
// pixel of the picture. Both are read half a DS pixel from their border, so a whole line, and both its sides, get one answer:
// pixel by pixel, two that run into each other got broken and double lines, and flecks beside them. As deep as each other
// (two steps of the DS's depth), the one of the lower ID takes the line.
bool inFront(vec2 at, vec2 one, int id) {
  int border = 1;
  // A loop of a fixed length: with an open one the whole pass took three times as long.
  for (int i = 1; i < 32; i++) {
    if (i >= uStepPixels || fieldId(texture(tField, at + one * float(i))) != id) break;
    border = i + 1;
  }
  int side = uStepPixels / 2;
  vec2 mine = at + one * float(border - 1 - side);
  vec2 other = at + one * float(border + side);
  if (fieldId(texture(tField, mine)) != id) mine = at;
  if (fieldId(texture(tField, other)) == id) other = at + one * float(uStepPixels);
  float even = fieldId(texture(tField, other)) < id ? 2.0 / 32767.0 : -2.0 / 32767.0;
  return texture(tDepth, other).r - texture(tDepth, mine).r > even;
}

void main() {
  // The poison's wobble (FieldView.wobble): every other band of 10 DS lines goes the other way.
  vec2 at = vec2(vUv.x + (mod(floor((1.0 - vUv.y) * 19.2), 2.0) < 0.5 ? uWobble : -uWobble), vUv.y);
  vec4 field = texture(tField, at);
  float depth = texture(tDepth, at).r;
  int id = fieldId(field);
  if (uShowIds) {
    outColor = vec4(field.r, 0.0, 0.0, 1.0);
    return;
  }
  // A layer under the 3D one (the Distortion World's sky) shows through the rear plane, and through the far
  // field where the fog blends alpha too (GX_FOGBLEND_COLOR_ALPHA).
  vec4 color = fieldColor(at);
  if (color.a == 0.0) discard;
  outColor = vec4(fogged(color.rgb, field, depth), color.a * mix(1.0, uFogAlpha / 31.0, fogAmount(field, depth)));
  if (!uEdges) return;
  vec2 offsets[4] = vec2[4](vec2(uStep.x, 0.0), vec2(-uStep.x, 0.0), vec2(0.0, uStep.y), vec2(0.0, -uStep.y));
  for (int i = 0; i < 4; i++) {
    vec2 n = at + offsets[i];
    vec4 nField = texture(tField, n);
    if (fieldId(nField) == id || !inFront(at, offsets[i] / float(uStepPixels), id)) continue;
    float nDepth = texture(tDepth, n).r;
    // The cutaway (cutaway.ts) ends softly: no line around it.
    if (nField.b > 0.5 && field.b < 0.5) continue;
    // Fog runs on both layers before the anti-aliasing blend (melonDS ScanlineFinalPass).
    vec3 edge = fogged(uEdgeColors[id / 8], field, depth);
    // The pixel below the edge is the far polygon, as drawn next to it; the rear plane (cleared depth) is alpha 0.
    if (nDepth >= 1.0) outColor.rgb = edge;
    else outColor.rgb = (edge * ${EDGE_COVERAGE}.0 + fogged(fieldColor(n).rgb, nField, nDepth) * ${32 - EDGE_COVERAGE}.0) / 32.0;
    break;
  }
}`;

/** Platinum COLOR_DARK_GRAY / COLOR_BLACK (constants/colors.h: RGB(4, 4, 4) = 0x1084 / 0). */
const DARK_GRAY = new THREE.Color(rgb5(4), rgb5(4), rgb5(4));
const BLACK = new THREE.Color(0, 0, 0);
/** area_data.c sOutdoorsEdgeMarkings / sIndoorsEdgeMarkings (indoors: ID 0–7 black). */
export const EDGE_COLORS = { outdoors: Array.from({ length: 8 }, () => DARK_GRAY), indoors: [BLACK, ...Array.from({ length: 7 }, () => DARK_GRAY)] };

export class Composite {
  readonly target: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  readonly quad: THREE.Mesh;

  constructor() {
    this.target = fieldTarget();
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.target.textures[0] },
        tField: { value: this.target.textures[1] },
        tDepth: { value: this.target.depthTexture },
        uStep: { value: new THREE.Vector2() },
        uStepPixels: { value: 1 },
        uEdges: { value: true },
        uShowIds: { value: false },
        uEdgeColors: { value: EDGE_COLORS.outdoors },
        uFog: { value: false },
        uFogOffset: { value: 0 },
        uFogStep: { value: 1 },
        uDensity: { value: new Array<number>(32).fill(0) },
        uFogColor: { value: new THREE.Color() },
        uRearTransparent: { value: false },
        uRear: { value: new THREE.Color(0, 0, 0) },
        uFogAlpha: { value: 31 },
        uLinearFog: { value: false },
        uFogFlat: { value: false },
        uFogRear: { value: true },
        uFogPlanes: { value: new THREE.Vector4(1, 2, 1, 2) },
        uFogShift: { value: 0 },
        uFogReach: { value: 1e9 },
        uFogAbove: { value: new THREE.Vector3() },
        uWobble: { value: 0 },
      },
    });
    this.scene.add((this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)));
  }

  setSize(width: number, height: number, dsPixel: number): void {
    this.target.setSize(width, height);
    const k = Math.max(1, Math.round(dsPixel));
    (this.material.uniforms.uStep!.value as THREE.Vector2).set(k / width, k / height);
    this.material.uniforms.uStepPixels!.value = k;
  }

  /**
   * Fog of the drawn weather (null = off) and the area's edge table. `debug` (test switches): `edges`
   * false leaves edge marking out; `ids` draws the polygon ID buffer instead (red = ID / 63).
   */
  configure(fog: Weather['fog'] | null, indoors: boolean, debug: { edges: boolean; ids: boolean } = { edges: true, ids: false }, under = false): void {
    const u = this.material.uniforms;
    // The DS's window depth until `linearFog` says otherwise (each frame, after this).
    u.uLinearFog!.value = false;
    // `under`: a layer is drawn under the field (the Distortion World's sky): the rear plane is clear and the
    // fog's alpha (GX_FOGBLEND_COLOR_ALPHA) fades the far field into it.
    u.uRearTransparent!.value = under;
    u.uFogAlpha!.value = under && fog ? fog.alpha : 31;
    this.material.transparent = under;
    u.uEdges!.value = debug.edges;
    u.uShowIds!.value = debug.ids;
    u.uEdgeColors!.value = indoors ? EDGE_COLORS.indoors : EDGE_COLORS.outdoors;
    u.uFog!.value = !!fog;
    if (!fog) return;
    u.uFogOffset!.value = fog.offset;
    u.uFogStep!.value = 0x400 >> fog.slope;
    u.uDensity!.value = fog.densities;
    (u.uFogColor!.value as THREE.Color).setRGB(...fog.color);
  }

  /** The colour where there is nothing at all: the DS's black, or the sky the angled camera sees over the map's far edge. */
  rear(color: readonly [number, number, number]): void {
    (this.material.uniforms.uRear!.value as THREE.Color).setRGB(...color);
  }

  /** Fog from linear view depth (the enhanced angled camera), or null: the DS's window depth. */
  linearFog(l: LinearFog | null): void {
    const u = this.material.uniforms;
    u.uLinearFog!.value = !!l;
    if (!l) return;
    (u.uFogPlanes!.value as THREE.Vector4).set(l.near, l.far, l.dsNear, l.dsFar);
    u.uFogShift!.value = l.shift;
    u.uFogFlat!.value = !!l.flat;
    u.uFogRear!.value = !l.bareRear;
    u.uFogReach!.value = Math.min(1e9, l.reach ?? 1e9);
    (u.uFogAbove!.value as THREE.Vector3).set(l.above?.tall ?? 0, l.above?.half ?? 0, l.above?.down ?? 0);
  }

  /**
   * For the enhanced post chain (after `configure`): the picture's alpha says how much of a pixel the fog leaves. Not
   * over a layer under the field, which the alpha blends into.
   */
  clearAlpha(): void {
    if (!this.material.transparent) this.material.uniforms.uFogAlpha!.value = 0;
  }

  /** The poison's wobble, as a fraction of the view's width (0: none). */
  wobble(width: number): void {
    this.material.uniforms.uWobble!.value = width;
  }

  /** Draws the composited field to the current render target (the screen). */
  draw(renderer: THREE.WebGLRenderer): void {
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.target.dispose();
    disposeTree(this.scene);
  }
}
