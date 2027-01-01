import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { SPAN } from './lamp-light.ts';
import { GROUND_SPAN, PUDDLE_DEPTH, type GroundMap } from './ground-map.ts';
import { GLINT_SHEET, noiseTexture } from './noise.ts';
import { ACTOR_MARK, WATER_STEP } from '../composite.ts';
import { BED_DEPTH } from '../water.ts';

/**
 * Light that knows where each pixel stands in the world (from the field's depth): contact shade, lamplight, cloud
 * shadows, light through leaves, a cave's dark, water and wet ground. Two steps:
 *
 * 1. `Light`, at one texel for every `uK` × `uK` pixels: how much light falls on the place (a factor of the picture's own
 *    colour, so the pixel art stays), the haze of light in the air over it (alpha; below 0 level ground that rain stands on) and, with `MIRROR`, what water shows.
 * 2. `Apply`, at full size: each pixel takes the texel of its own surface (the nearest in depth of the four around it, so
 *    a wall's light does not smear over the ground behind it), with glints and puddles on the art's own pixels.
 *
 * Both work on whole world units, the size of a map texel, so light moves over the ground in the art's steps.
 */

/**
 * A dark cave: how far (world units) the player's light is whole and where it ends, what is left of it behind rock, and the
 * colour of the dark and of the light, as factors of the DS's picture. The dark stays light enough to find the way in.
 */
const CAVE = { near: 30, far: 225, behind: 0.22, dark: [0.26, 0.31, 0.46], lit: [1.08, 1.02, 0.9] };

/**
 * What stands round the player's light, seen from it, drawn again each frame: for each of `TURNS` ways out (across) and
 * `STEPS` distances (up), the steepest rise from the light to the rock up to there, and how far off that rock is. A place
 * is lit when it stands over that rise. So every step of the way counts, and a shadow's edge has no stairs; it is as soft
 * as a light `size` world units across makes it: narrow at the rock, wider the farther the shadow falls (`widest`: to each
 * side, radians). Rock nearer to a place than `own` is the place's own, and hides nothing.
 */
const HORIZON = { full: { TURNS: 512, STEPS: 96 }, low: { TURNS: 256, STEPS: 64 }, size: 7, widest: 0.1, own: 8 };
const TURN = (2 * Math.PI).toFixed(5);
/** The most people that puddles mirror at once. */
export const PEOPLE = 8;

const COMMON = /* glsl */ `
precision highp float;
uniform highp sampler2D tDepth;
uniform sampler2D tField;
uniform sampler2D tNoise;
uniform mat4 uInverse;
uniform vec3 uEye;
uniform vec3 uForward;
uniform bool uPersp;
uniform float uNear;
uniform float uFar;
uniform int uK;
uniform float uTime;
uniform float uWet;
uniform sampler2D tPuddles;
uniform vec2 uCorner;
uniform vec3 uSky;
uniform float uClouds;
#ifdef CAVE
uniform float uCave;
#endif

float linearDepth(float d) { return uPersp ? uNear * uFar / (uFar - d * (uFar - uNear)) : uNear + d * (uFar - uNear); }
vec3 worldAt(vec2 pixel, float d) {
  vec4 p = uInverse * vec4(pixel / vec2(textureSize(tDepth, 0)) * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
/** 0 no water, 1 sea, 2 river, 3 still water, 4 a see-through pond's bed (water.ts). */
int waterAt(ivec2 pixel) { return int(texelFetch(tField, pixel, 0).g / ${WATER_STEP.toFixed(3)} + 0.5); }
bool actorAt(ivec2 pixel) { return abs(texelFetch(tField, pixel, 0).b - ${ACTOR_MARK.toFixed(2)}) < 0.05; }

`;

const VERTEX = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** `HORIZON`'s map. */
const HORIZON_FRAGMENT = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 outMost;
uniform vec3 uTorch;
uniform vec3 uLampMiddle;
uniform highp sampler2D tHeights;
void main() {
  float turn = gl_FragCoord.x / float(TURNS) * ${TURN};
  vec2 way = vec2(cos(turn), sin(turn));
  vec2 most = vec2(-1000.0, 1.0);
  for (int i = 1; i <= int(gl_FragCoord.y) + 1; i++) {
    float far = float(i) * ${CAVE.far.toFixed(1)} / float(STEPS);
    vec2 at = (uTorch.xz + way * far - uLampMiddle.xz) / ${SPAN.toFixed(1)};
    float rise = (uLampMiddle.y + texture(tHeights, vec2(0.5 + at.x, 0.5 - at.y)).r - uTorch.y) / far;
    if (rise > most.x) most = vec2(rise, far);
  }
  outMost = vec4(most, 0.0, 1.0);
}`;

/** Rays through leaves: steps in the air; the mirror's steps. */
const LIGHT_FRAGMENT = /* glsl */ `
${COMMON}
layout(location = 0) out vec4 outLight;
uniform sampler2D tDiffuse;
#ifdef MIRROR
layout(location = 1) out vec4 outMirror;
uniform mat4 uViewProjection;
#endif
uniform float uAO;
uniform float uProjScale;
uniform float uCanopy;
uniform vec3 uCanopyShade;
uniform vec3 uCanopySun;
uniform vec3 uTarget;
uniform float uLamps;
uniform sampler2D tLamps;
uniform vec3 uLampMiddle;
#ifdef CAVE
uniform vec3 uTorch;
uniform vec3 uActor;
uniform highp sampler2D tHorizon;

/** How much of the light the rock hides on column \`turn\` of \`HORIZON\`'s map from a place that stands \`rise\` from it; and how far off the rock is. */
vec2 rock(float turn, float row, float rise) {
  vec2 most = texture(tHorizon, vec2((turn + 0.5) / float(TURNS), row)).rg;
  return vec2(smoothstep(0.0, 18.0, (most.x - rise) * most.y), most.y);
}

/** How much of the light reaches p past the rock. */
float openTo(vec3 p) {
  vec2 way = p.xz - uTorch.xz;
  float far = length(way);
  if (far < ${HORIZON.own.toFixed(1)}) return 1.0;
  float rise = (p.y - uTorch.y) / far;
  float turn = atan(way.y, way.x) / ${TURN} * float(TURNS) - 0.5;
  float row = ((far - ${HORIZON.own.toFixed(1)}) / ${CAVE.far.toFixed(1)} * float(STEPS) - 0.5) / float(STEPS);
  float widest = ${(HORIZON.widest / 2 / Math.PI).toFixed(5)} * float(TURNS);
  float seen = 0.0;
  float off = 0.0;
  for (int i = -2; i <= 2; i++) {
    vec2 r = rock(floor(turn + 0.5 + float(i) / 2.0 * widest), row, rise);
    seen += r.x;
    off += r.x * r.y;
  }
  if (seen <= 0.0) return 1.0;
  float wide = clamp(${HORIZON.size.toFixed(1)} * (seen / off - 1.0 / far) / ${TURN} * float(TURNS), 1.5, widest);
  // Whole columns, each by its share of the light: nothing jumps as the light moves over them.
  float hidden = 0.0;
  float all = 0.0;
  for (float c = ceil(turn - wide); c <= turn + wide; c++) {
    float share = 1.0 - abs(c - turn) / wide;
    hidden += share * rock(c, row, rise).x;
    all += share;
  }
  return 1.0 - hidden / all;
}

/** The light the player carries through a cave, on a place that faces n (people are cards: lit whole): round, soft, stopped by rock. */
float torch(vec3 p, vec3 n, bool card) {
  vec3 way = uTorch - p;
  float far = length(way);
  float light = 1.0 - smoothstep(${CAVE.near.toFixed(1)}, ${CAVE.far.toFixed(1)}, far);
  if (light <= 0.0) return 0.0;
  // What turns away from it is darker, but for what stands right beside it (the player).
  if (!card) light *= mix(1.0, clamp(0.5 + 0.7 * dot(n, way / far), 0.0, 1.0), smoothstep(10.0, 48.0, far));
  return light * mix(${CAVE.behind.toFixed(2)}, 1.0, openTo(p + n * 3.0));
}
#endif

/** The contact shade's places around a pixel, one of each pair. */
const vec2 PLACES[PAIRS] = SPIRAL;
/**
 * Contact shade by unsharp-masking the depth (Luft et al. 2006): pairs of opposite places cancel on a flat slope. On a wall
 * only what touches it shades it: furniture that stands free of it lies as deep as the wall higher up, and left stains there.
 * \`slope\` is the wall's own depth by the pixel.
 */
float occlusion(ivec2 pixel, float z, vec2 slope, bool wall) {
  float r = clamp(12.0 * uProjScale / (uPersp ? z : 1.0), 2.0, 48.0);
  ivec2 last = textureSize(tDepth, 0) - 1;
  float occ = 0.0;
  for (int i = 0; i < PAIRS; i++) {
    vec2 o = round(PLACES[i] * r);
    float za = linearDepth(texelFetch(tDepth, clamp(pixel + ivec2(o), ivec2(0), last), 0).r);
    float zb = linearDepth(texelFetch(tDepth, clamp(pixel - ivec2(o), ivec2(0), last), 0).r);
    float hit = clamp((z - 0.5 * (za + zb)) / 6.0, 0.0, 1.0) * (1.0 - smoothstep(6.0, 16.0, abs(z - min(za, zb))));
    if (wall && hit > 0.02) {
      // How far off the wall the nearer side is, followed back to where its edge crosses the way there: about 0 if it touches.
      float gap = z + dot(slope, o) - za;
      float other = z - dot(slope, o) - zb;
      if (other > gap) {
        o = -o;
        gap = other;
      }
      float on = 0.0;
      float over = 1.0;
      for (int k = 0; k < 5; k++) {
        float m = 0.5 * (on + over);
        vec2 at = round(o * m);
        float off = z + dot(slope, at) - linearDepth(texelFetch(tDepth, clamp(pixel + ivec2(at), ivec2(0), last), 0).r);
        if (off < 0.5) on = m;
        else {
          over = m;
          gap = off;
        }
      }
      hit *= 1.0 - smoothstep(1.75, 3.5, gap);
    }
    // A character casts a shadow of its own, and stands nearer than its feet (draw-order.ts).
    if (hit > 0.02 && (actorAt(clamp(pixel + ivec2(o), ivec2(0), last)) || actorAt(clamp(pixel - ivec2(o), ivec2(0), last)))) hit = 0.0;
    occ += hit;
  }
  return occ / float(PAIRS);
}

/** The light the leaves let through to a place: gaps that sway slowly. The sun stands to the north-west. */
float gaps(vec3 q) {
  vec2 c = q.xz + vec2(0.55, -0.35) * q.y + vec2(sin(uTime * 0.31), cos(uTime * 0.23)) * 5.0;
  vec4 n = texture(tNoise, c / 480.0);
  return smoothstep(0.585, 0.665, n.r * 0.68 + n.g * 0.32);
}

#ifdef MIRROR
/**
 * What the mirrored view ray from p meets on the picture (alpha: how sure), in steps that grow. A character is a card that
 * leans to the camera, so the ray meets it nearly edge-on: without \`people\` it goes past them.
 */
vec4 mirrored(vec3 p, vec3 n, vec3 v, bool people) {
  vec3 r = reflect(v, n);
  vec2 size = vec2(textureSize(tDepth, 0));
  float last = 0.0;
  float s = 2.5;
  for (int i = 0; i < 26; i++) {
    vec4 c = uViewProjection * vec4(p + r * s, 1.0);
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    float d = texelFetch(tDepth, ivec2(uv * size), 0).r;
    if (d < 1.0) {
      vec3 w = worldAt(uv * size, d);
      float behind = dot(p + r * s - w, v);
      // Solid where the ray passes behind it, but not far behind: a thin thing hides little.
      if (behind > 0.0 && behind < 22.0 + s * 0.25 && w.y > p.y + 1.0 && (people || !actorAt(ivec2(uv * size)))) {
        float a = last, b = s, rest = behind;
        for (int k = 0; k < 4; k++) {
          float m = 0.5 * (a + b);
          vec4 e = uViewProjection * vec4(p + r * m, 1.0);
          vec2 q = e.xy / e.w * 0.5 + 0.5;
          float off = dot(p + r * m - worldAt(q * size, texelFetch(tDepth, ivec2(q * size), 0).r), v);
          if (off > 0.0) { b = m; uv = q; rest = off; } else a = m;
        }
        // Passed under it, not met on the way in: the ray ended in the bank before it. Level ground looks like that bank;
        // someone's feet over it do not.
        ivec2 at = ivec2(uv * size);
        float rise = worldAt(vec2(at) + 0.5, texelFetch(tDepth, at, 0).r).y - worldAt(vec2(at) + vec2(0.5, -1.5), texelFetch(tDepth, max(at - ivec2(0, 2), ivec2(0)), 0).r).y;
        if (rest < 1.5 + (b - a) * 2.0 || abs(rise) < 0.1) return vec4(texelFetch(tDiffuse, at, 0).rgb, 1.0 - smoothstep(60.0, 180.0, s));
      }
    }
    last = s;
    s = s * 1.1 + 1.6;
  }
  return vec4(uSky, 0.0);
}
#endif

void main() {
  ivec2 last = textureSize(tDepth, 0) - 1;
  ivec2 pixel = min(ivec2(gl_FragCoord.xy) * uK + uK / 2, last);
  float d = texelFetch(tDepth, pixel, 0).r;
  outLight = vec4(1.0, 1.0, 1.0, 0.0);
#ifdef MIRROR
  outMirror = vec4(0.0);
#endif
  if (d >= 1.0) return;
  vec2 centre = vec2(pixel) + 0.5;
  vec3 p = worldAt(centre, d);
  vec3 v = uPersp ? normalize(p - uEye) : uForward;
  // The surface's normal, from the neighbours that lie on it: the nearer in depth of each two.
  vec3 px = worldAt(centre + vec2(1.0, 0.0), texelFetch(tDepth, min(pixel + ivec2(1, 0), last), 0).r) - p;
  vec3 mx = p - worldAt(centre - vec2(1.0, 0.0), texelFetch(tDepth, max(pixel - ivec2(1, 0), ivec2(0)), 0).r);
  vec3 py = worldAt(centre + vec2(0.0, 1.0), texelFetch(tDepth, min(pixel + ivec2(0, 1), last), 0).r) - p;
  vec3 my = p - worldAt(centre - vec2(0.0, 1.0), texelFetch(tDepth, max(pixel - ivec2(0, 1), ivec2(0)), 0).r);
  vec3 dx = dot(px, px) < dot(mx, mx) ? px : mx;
  vec3 dy = dot(py, py) < dot(my, my) ? py : my;
  vec3 n = normalize(cross(dx, dy));
  vec2 art = floor(p.xz + 0.01) + 0.5;

  vec3 light = vec3(1.0);
  float air = 0.0;
  if (uAO > 0.0) light *= 1.0 - uAO * occlusion(pixel, linearDepth(d), vec2(dot(dx, uForward), dot(dy, uForward)), abs(n.y) < 0.3);

  if (uClouds > 0.0) {
    // Small enough that sun and shade are in view at once; the sun between them makes up for the shade.
    vec2 w = art / 1300.0 + vec2(uTime * 0.0062, uTime * 0.0025);
    vec4 c = texture(tNoise, w);
    float shade = smoothstep(0.5, 0.82, c.r * 0.84 + texture(tNoise, w * 2.3 + 0.37).r * 0.16);
    // Not on a sky that a mod's map paints far off: it stands upright, and would show them as stripes.
    light *= mix(vec3(1.0), mix(vec3(1.19, 1.175, 1.13), vec3(0.8, 0.85, 0.92), shade), uClouds * (1.0 - smoothstep(1100.0, 1700.0, distance(p.xz, uTarget.xz))));
  }

  if (uCanopy > 0.0) {
    // The gaps' patches lie around the player: far off they would read as clouds, and only the shade is left.
    float near = 1.0 - smoothstep(170.0, 420.0, distance(p.xz, uTarget.xz));
    light *= mix(vec3(1.0), mix(uCanopyShade, uCanopySun, gaps(vec3(art.x, p.y, art.y)) * near), uCanopy);
    // The same gaps through the air between the eye and the ground: shafts that stand on their patches.
    float grain = texelFetch(tNoise, ivec2(gl_FragCoord.xy) & 255, 0).a;
    for (int i = 0; i < SHAFT; i++) {
      vec3 q = p - v * (float(i) + 0.25 + 0.5 * grain) * (150.0 / float(SHAFT));
      air += gaps(q) * smoothstep(120.0, 20.0, q.y - p.y);
    }
    air *= uCanopy * near / float(SHAFT);
  }

#ifdef CAVE
  if (uCave > 0.0) {
    bool actor = actorAt(pixel);
    float lit = torch(vec3(art.x, floor(p.y) + 0.5, art.y), n, actor);
    vec3 cave = mix(vec3(${CAVE.dark.join(', ')}), vec3(${CAVE.lit.join(', ')}), lit);
    // The DS draws people darker than the rock in some caves: by this light they show their own colours.
    if (actor) cave *= mix(vec3(1.0), uActor, lit);
    light *= mix(vec3(1.0), cave, uCave);
  }
#endif

  if (uLamps > 0.0) {
    // A wall takes the light of the ground before it, so it is dark where the lamp stands behind it.
    vec2 at = (art + n.xz * 4.0 - uLampMiddle.xz) / ${SPAN.toFixed(1)};
    vec4 lamp = texture(tLamps, vec2(0.5 + at.x, 0.5 - at.y));
    float strength = max(lamp.r, max(lamp.g, lamp.b));
    if (strength > 0.001) {
      float over = p.y - uLampMiddle.y - lamp.a / strength;
      vec2 edge = smoothstep(vec2(0.5), vec2(0.44), abs(at));
      // The DS's night light is blue: what a lamp lights shows the colour under it.
#ifdef CAVE
      // A cave's dark has no such colour: there the light is simply added.
      vec3 shine = lamp.rgb * uLamps * (1.0 - smoothstep(4.0, 30.0, over)) * edge.x * edge.y;
      light = mix(light * (1.0 + shine / vec3(0.62, 0.66, 1.0)), light + shine, uCave);
#else
      light *= 1.0 + lamp.rgb / vec3(0.62, 0.66, 1.0) * uLamps * (1.0 - smoothstep(4.0, 30.0, over)) * edge.x * edge.y;
#endif
    }
  }
  int water = waterAt(pixel);
  // The ground: a tree is a card that leans back to the DS camera.
  bool level = n.y > 0.97;
  if (level && water == 0) light *= 1.0 - 0.16 * uWet;
  bool wet = uWet > 0.0 && water == 0 && level && !actorAt(pixel);
  // No light stands in the air where it rains.
  outLight = vec4(light, wet ? -1.0 : air);

#ifdef MIRROR
  if (level && water > 0) {
    // Ripples in whole world units, so the mirror picture breaks into pixels; the sea's are the tallest, a pond's faint.
    // A pond's mirror is its surface, over the bed the depth holds: at the player's feet, if those are about as high.
    if (water == 4) {
      float over = uTarget.y - p.y;
      p -= v * ((over > 12.0 && over < 36.0 ? over : ${BED_DEPTH.toFixed(1)}) / max(0.2, -v.y));
    }
    vec3 swell = water == 1 ? vec3(0.03, 0.022, 1.7) : water == 2 ? vec3(0.022, 0.016, 2.6) : vec3(0.007, 0.005, 0.8);
    vec3 normal = normalize(vec3(
      (sin(art.y * 0.55 + uTime * swell.z) + sin(art.y * 0.23 - uTime * swell.z * 0.65 + art.x * 0.09)) * swell.x,
      1.0, sin(art.y * 0.8 + uTime * swell.z * 1.35) * swell.y));
    // By a river, a pond or a lake the DS draws people's mirrored picture itself.
    vec4 m = mirrored(p, normal, v, water == 1);
    // Low views mirror more (Fresnel). A pond is a clear mirror, the open sea hardly one.
    float graze = 1.0 - abs(v.y);
    float clear = water == 1 ? 0.62 : water == 2 ? 0.75 : 0.95;
    outMirror = vec4(m.rgb, m.a * clear * (0.22 + 0.75 * graze));
  }
#endif
}`;

/** `PLACES` for GLSL. Worked out per pixel it cost a quarter of the pass. */
const spiral = (pairs: number): string =>
  `vec2[](${Array.from({ length: pairs }, (_, i) => [Math.cos, Math.sin].map((f) => (f(i * 2.39996) * Math.sqrt((i + 0.5) / pairs)).toFixed(5)).join(', ')).map((at) => `vec2(${at})`).join(', ')})`;

/** The turn of the glints' sheets, column by column. */
const GLINT_TURN = [GLINT_SHEET.turn[0], -GLINT_SHEET.turn[1], GLINT_SHEET.turn[1], GLINT_SHEET.turn[0]].map((v) => v.toFixed(3)).join(', ');

const APPLY_FRAGMENT = /* glsl */ `
${COMMON}
layout(location = 0) out vec4 outColor;
uniform sampler2D tDiffuse;
uniform sampler2D tLight;
#ifdef MIRROR
uniform sampler2D tMirror;
#endif
uniform vec3 uBeam;
uniform float uWater;
uniform vec3 uGlint;
uniform float uTwinkle;
uniform float uRain;
uniform float uShine;
/** People: where their feet touch the ground on the picture (pixels), half their width and their height. */
uniform mat4 uViewProjection;
uniform vec4 uPeople[${PEOPLE}];
uniform int uCount;

/**
 * How far inside a puddle a place is, world units: 0 at the water's edge, below it the ground around (ground-map.ts). As
 * the ground dries they draw in to their middles.
 */
float poolAt(vec2 art) {
  float deep = (texture(tPuddles, (art - uCorner) / ${GROUND_SPAN.toFixed(1)}).r * 2.0 - 1.0) * ${PUDDLE_DEPTH.toFixed(1)};
  return deep + 5.0 * (texture(tNoise, art / 300.0).g - 0.5) - ${PUDDLE_DEPTH.toFixed(1)} * (1.0 - uWet);
}

/** The row of the picture on which what stands at w has its foot, over ground as high as p; trees lean back like cards. */
float footOf(vec3 w, vec3 p) {
  float up = w.y - p.y;
  vec4 c = uViewProjection * vec4(w.x, p.y, w.z + 0.7 * up, 1.0);
  return (c.y / c.w * 0.5 + 0.5) * float(textureSize(tDepth, 0).y);
}

/**
 * What stands behind the puddle at p, upside down from its foot (a true mirror's ray meets the leaning cards that trees
 * are edge-on): up the picture's column, the row whose own mirrored row is this pixel's.
 */
vec4 standing(vec3 p) {
  float s = 2.0 * float(uK);
  float at = gl_FragCoord.y;
  float over = 0.0;
  for (int i = 0; i < 30; i++) {
    at += s;
    ivec2 pixel = ivec2(gl_FragCoord.x, at);
    if (pixel.y >= textureSize(tDepth, 0).y) break;
    float d = texelFetch(tDepth, pixel, 0).r;
    vec3 w = worldAt(vec2(pixel) + 0.5, d);
    if (d < 1.0 && w.y > p.y + 2.0 && !actorAt(pixel)) {
      float off = 2.0 * footOf(w, p) - at - gl_FragCoord.y;
      if (off <= 0.0) {
        if (off < -4.0 * s) return vec4(0.0);
        // Between this row and the last, where they meet.
        ivec2 to = over > 0.0 ? ivec2(pixel.x, at - s * off / (off - over)) : pixel;
        return vec4(texelFetch(tDiffuse, to, 0).rgb, 1.0);
      }
      over = off;
    } else over = 0.0;
    s *= 1.09;
  }
  return vec4(0.0);
}

/** What a puddle at p shows: the sky with its clouds, what stands behind it, and the people before it. */
vec3 reflected(vec3 p, vec3 v) {
  float wave = sin(p.z * 0.9 + uTime * 1.3) + sin(p.z * 0.37 - uTime * 0.9 + p.x * 0.2);
  // As far up as the clouds hang, so the sky moves less over the ground than the ground on the picture, but moves.
  vec2 w = (p.xz + v.xz / max(0.25, -v.y) * 420.0 + wave * 2.0) / 560.0 - vec2(uTime * 0.008, uTime * 0.003);
  float cloud = texture(tNoise, w).r * 0.6 + texture(tNoise, w * 2.3 + 0.61).r * 0.25 + texture(tNoise, w * 2.3).g * 0.15;
  // Darker than the sky itself, as water is.
  vec3 seen = uShine * mix(uSky * mix(uSky, vec3(1.0), 0.25), min(uSky * 1.2, vec3(1.0)), smoothstep(0.38, 0.62, cloud));
  vec4 thing = standing(p);
  seen = mix(seen, thing.rgb, 0.62 * thing.a);
  for (int i = 0; i < uCount; i++) {
    vec4 who = uPeople[i];
    vec2 off = gl_FragCoord.xy - who.xy;
    if (off.y > 0.0 || off.y < -who.w || abs(off.x) > who.z) continue;
    ivec2 at = ivec2(gl_FragCoord.x + round(wave * 0.35) * who.w / 32.0, who.y - off.y);
    if (actorAt(at)) seen = mix(seen, texelFetch(tDiffuse, at, 0).rgb, 0.8);
  }
  return seen;
}
#ifdef CAVE
const vec3 CAVE_DARK = vec3(${CAVE.dark.join(', ')});
#endif

void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(tDiffuse, pixel, 0);
  float d = texelFetch(tDepth, pixel, 0).r;
  outColor = base;
  if (d >= 1.0) {
#ifdef CAVE
    outColor.rgb *= mix(vec3(1.0), CAVE_DARK, uCave);
#endif
    return;
  }

  ivec2 lo = pixel / uK;
  ivec2 last = textureSize(tDepth, 0) - 1;
  float z = linearDepth(d);
  float best = abs(linearDepth(texelFetch(tDepth, min(lo * uK + uK / 2, last), 0).r) - z);
  if (best > 2.5) {
    ivec2 side = ivec2(greaterThanEqual(pixel - lo * uK, ivec2((uK + 1) / 2))) * 2 - 1;
    ivec2 end = textureSize(tLight, 0) - 1;
    ivec2 at = lo;
    for (int i = 1; i < 4; i++) {
      ivec2 c = clamp(at + side * ivec2(i & 1, i >> 1), ivec2(0), end);
      float off = abs(linearDepth(texelFetch(tDepth, min(c * uK + uK / 2, last), 0).r) - z);
      if (off < best) { best = off; lo = c; }
    }
  }
  vec4 light = texelFetch(tLight, lo, 0);
  // The fog leaves base.a of a pixel (composite.ts clearAlpha): light behind it is hidden too.
  float clear = clamp(base.a, 0.0, 1.0);
#ifdef CAVE
  // A cave's fog is as dark as the cave, and stays under white in the player's light.
  vec3 color = base.rgb * mix(mix(vec3(1.0), min(light.rgb, vec3(0.82)), uCave), light.rgb, clear);
#else
  vec3 color = base.rgb * mix(vec3(1.0), light.rgb, clear);
#endif
  // Strong lamplight brings its own colour: a green lawn under a warm window turns to warm grey, not to neon.
  float glow = clamp(max(light.r, max(light.g, light.b)) - 1.0, 0.0, 1.0) * clear;
  color = mix(color, dot(base.rgb, vec3(0.299, 0.587, 0.114)) * light.rgb, 0.3 * glow);
#ifdef CAVE
  // The white of the daylight painted before a way out stays white.
  if (uCave > 0.0) color = mix(color, vec3(max(color.r, max(color.g, color.b))), uCave * smoothstep(0.75, 0.95, min(base.r, min(base.g, base.b))));
#endif

  int water = uWater > 0.0 ? waterAt(pixel) : 0;
  if (water > 0 || uWet > 0.0) {
    vec3 p = worldAt(vec2(pixel) + 0.5, d);
    vec2 art = floor(p.xz + 0.01);
    if (water > 0) {
      vec3 v = uPersp ? normalize(p - uEye) : uForward;
      color = mix(color, uSky, uWater * clear * (water >= 3 ? 0.16 : 0.09) * (0.3 + 0.7 * (1.0 - abs(v.y))));
      if (uClouds > 0.0 && water >= 2) {
        // Clouds in the sky it mirrors: smaller and farther than their shadows, and against their way.
        vec2 w = (art + 0.5) / vec2(900.0, 560.0) - vec2(uTime * 0.0042, uTime * 0.0016);
        float cloud = smoothstep(0.58, 0.68, texture(tNoise, w).r * 0.6 + texture(tNoise, w * 2.3 + 0.61).r * 0.25 + texture(tNoise, w * 2.3).g * 0.15);
        color = mix(color, mix(uSky, vec3(1.0), 0.6), 0.28 * cloud * uClouds * clear);
      }
#ifdef MIRROR
      vec4 m = texelFetch(tMirror, lo, 0);
      // A few rows alone (two DS pixels) are a tree the ray passed close by, not a mirror picture.
      if (texelFetch(tMirror, lo + ivec2(0, 4), 0).a + texelFetch(tMirror, lo - ivec2(0, 4), 0).a <= 0.0) m.a = 0.0;
      color = mix(color, m.rgb, m.a * clear);
#endif
      // Sun or moon on the ripples: single texels, in sheets that drift; a river's run with it, a pond has few.
      ivec2 cell = ivec2(art + (water == 2 ? vec2(0.0, floor(uTwinkle * 6.0)) : vec2(0.0)));
      // Of two texels: one alone has 256 values, of which a pond's share lights one or two, so all its glints blinked as one.
      float own = texelFetch(tNoise, cell & 255, 0).a + texelFetch(tNoise, (cell + ivec2(91, 37)) & 255, 0).a / 256.0;
      vec4 n = texture(tNoise, mat2(${GLINT_TURN}) * art / ${GLINT_SHEET.across.toFixed(1)} + vec2(uTime * 0.0035, -uTime * 0.005));
      float sheet = smoothstep(${GLINT_SHEET.edge[0].toFixed(2)}, ${GLINT_SHEET.edge[1].toFixed(2)}, mix(n.r, n.g, ${GLINT_SHEET.fine.toFixed(2)}));
      float seed = fract(own * 61.7 + floor(uTwinkle * 2.5 + own * 9.0) * 0.37);
      float share = water == 1 ? 0.022 : water == 2 ? 0.016 : 0.006;
      color += uGlint * uWater * clear * step(1.0 - share, seed) * sheet;
    } else {
      float deep = light.a < 0.0 ? poolAt(art + 0.5) : -100.0;
      // Damp ground around the water, darker toward it in steps of the art.
      if (deep > -5.0) color *= 1.0 - clear * (deep > -1.2 ? 0.42 : deep > -3.0 ? 0.2 : 0.09);
      if (deep > 0.0) {
        vec3 at = vec3(art.x + 0.5, p.y, art.y + 0.5);
        vec3 v = uPersp ? normalize(at - uEye) : uForward;
        // The ground shows through at the edge, and less the lower the view.
        float much = mix(0.7, 0.88, 1.0 - abs(v.y)) * (deep > 1.2 ? 1.0 : 0.7);
        color = mix(color, reflected(at, v), much * clear);
        // A drop's ring in every other cell.
        vec2 cell = floor(art / 13.0);
        float own = texelFetch(tNoise, ivec2(cell) & 255, 0).a;
        float t = fract(uTime * 0.9 + own * 7.0);
        vec2 middle = (cell + 0.3 + 0.4 * vec2(own, fract(own * 13.7))) * 13.0;
        float ring = abs(distance(art + 0.5, middle) - t * 5.5);
        color += uSky * (ring < 0.75 && own > 0.45 ? 0.34 * (1.0 - t) : 0.0) * uRain * clear;
      }
    }
  }

  // Light in the air lies over what is behind it (screen blend), never past white.
  color = 1.0 - (1.0 - min(color, vec3(1.0))) * (1.0 - uBeam * max(0.0, light.a) * clear) + max(color - 1.0, vec3(0.0));

  // Lit places end in a soft shoulder that keeps hue and texture, under the white of the text boxes.
  float top = max(color.r, max(color.g, color.b));
  float had = max(base.r, max(base.g, base.b));
  float knee = max(0.72, had);
  if (top > knee && knee < 0.94) color *= (knee + (0.94 - knee) * (1.0 - exp(-(top - knee) / (0.94 - knee)))) / top;
  else if (top > had && knee >= 0.94) color *= knee / top;
  outColor = vec4(color, base.a);
}`;

export interface SceneLightFrame {
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  depth: THREE.Texture;
  field: THREE.Texture;
  target: THREE.Vector3;
  /** Seconds, for what moves, and for what twinkles. */
  time: number;
  twinkle: number;
  /** Contact shade's strength; 0 none. */
  ao: number;
  /** Cloud shadows, 0..1. */
  clouds: number;
  /** Light through leaves: `amount` 0..1, the ground's shade, the light in the gaps, and the light in the air. */
  canopy: { amount: number; shade: THREE.Vector3Tuple; sun: THREE.Vector3Tuple; beam: THREE.Vector3Tuple };
  /** Lamplight's strength (0 by day) and its map. */
  lamps: { strength: number; map: THREE.Texture | null; middle: THREE.Vector3 };
  /** How dark the cave is, 0..1, the player's light in it, what it makes of the DS's light on people, and the rock around it from above. */
  cave: { amount: number; torch: THREE.Vector3; actor: THREE.Color; heights: THREE.Texture | null };
  /** Water glints and sheen, 0..1. */
  water: number;
  /** The rain, and the water it leaves on the ground, 0..1. */
  rain: number;
  wet: number;
  /** How bright the sky is in a puddle, 0..1. */
  shine: number;
  ground: GroundMap;
  /** The people puddles may mirror (`PEOPLE` at most): feet (x, y), half the width and the height on the picture, in pixels. */
  people: readonly THREE.Vector4[];
  sky: THREE.Vector3Tuple;
  glint: THREE.Vector3Tuple;
}

export class SceneLightPass extends Pass {
  private readonly noise = noiseTexture();
  private readonly shared = {
    tDepth: { value: null as THREE.Texture | null },
    tField: { value: null as THREE.Texture | null },
    tNoise: { value: this.noise },
    uInverse: { value: new THREE.Matrix4() },
    uEye: { value: new THREE.Vector3() },
    uForward: { value: new THREE.Vector3() },
    uPersp: { value: true },
    uNear: { value: 1 },
    uFar: { value: 1000 },
    uK: { value: 2 },
    uTime: { value: 0 },
    uWet: { value: 0 },
    tPuddles: { value: null as THREE.Texture | null },
    uCorner: { value: new THREE.Vector2() },
    uSky: { value: new THREE.Vector3() },
    uClouds: { value: 0 },
    uCave: { value: 0 },
    tDiffuse: { value: null as THREE.Texture | null },
  };
  private readonly light = {
    uViewProjection: { value: new THREE.Matrix4() },
    uAO: { value: 0 },
    uProjScale: { value: 1 },
    uCanopy: { value: 0 },
    uCanopyShade: { value: new THREE.Vector3() },
    uCanopySun: { value: new THREE.Vector3() },
    uTarget: { value: new THREE.Vector3() },
    uLamps: { value: 0 },
    tLamps: { value: null as THREE.Texture | null },
    uLampMiddle: { value: new THREE.Vector3() },
    uActor: { value: new THREE.Color() },
    uTorch: { value: new THREE.Vector3() },
    tHeights: { value: null as THREE.Texture | null },
    tHorizon: { value: null as THREE.Texture | null },
  };
  private readonly apply = {
    uViewProjection: this.light.uViewProjection,
    tLight: { value: null as THREE.Texture | null },
    tMirror: { value: null as THREE.Texture | null },
    uBeam: { value: new THREE.Vector3() },
    uWater: { value: 0 },
    uGlint: { value: new THREE.Vector3() },
    uTwinkle: { value: 0 },
    uRain: { value: 0 },
    uShine: { value: 0 },
    uPeople: { value: Array.from({ length: PEOPLE }, () => new THREE.Vector4()) },
    uCount: { value: 0 },
  };
  private readonly lightMaterial = material(LIGHT_FRAGMENT, { ...this.shared, ...this.light });
  private readonly applyMaterial = material(APPLY_FRAGMENT, { ...this.shared, ...this.apply });
  private readonly horizonMaterial = material(HORIZON_FRAGMENT, { uTorch: this.light.uTorch, uLampMiddle: this.light.uLampMiddle, tHeights: this.light.tHeights });
  private readonly quad = new FullScreenQuad();
  private target: THREE.WebGLRenderTarget | null = null;
  private horizon: THREE.WebGLRenderTarget | null = null;
  private size = { width: 1, height: 1, dsPixel: 1 };
  private options = { mirror: false, low: false, caves: false };

  /** `mirror`: water mirrors; `low`: a phone's step counts and grain. */
  /** `caves`: the style has dark caves; the others' shaders are without them. */
  configure(options: { mirror: boolean; low: boolean; caves: boolean }): void {
    if (this.target && options.mirror === this.options.mirror && options.low === this.options.low && options.caves === this.options.caves) return;
    this.options = options;
    const pairs = options.low ? 4 : 8;
    const defines = { PAIRS: pairs, SPIRAL: spiral(pairs), SHAFT: options.low ? 6 : 12, ...(options.mirror ? { MIRROR: '' } : {}), ...(options.caves ? { CAVE: '', ...HORIZON[options.low ? 'low' : 'full'] } : {}) };
    for (const m of [this.lightMaterial, this.applyMaterial, this.horizonMaterial]) {
      m.defines = { ...defines };
      m.needsUpdate = true;
    }
    this.target?.dispose();
    this.target = new THREE.WebGLRenderTarget(1, 1, { count: options.mirror ? 2 : 1, type: THREE.HalfFloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, depthBuffer: false });
    this.horizon?.dispose();
    this.horizon = null;
    if (options.caves) {
      const { TURNS, STEPS } = HORIZON[options.low ? 'low' : 'full'];
      this.horizon = new THREE.WebGLRenderTarget(TURNS, STEPS, { format: THREE.RGFormat, type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, depthBuffer: false });
      this.light.tHorizon.value = this.horizon.texture;
    }
    this.resize();
  }

  /** What it draws with as it is configured. */
  get materials(): THREE.Material[] {
    return [this.lightMaterial, this.applyMaterial, ...(this.options.caves ? [this.horizonMaterial] : [])];
  }

  /** `dsPixel`: buffer pixels per DS pixel. */
  setPixels(width: number, height: number, dsPixel: number): void {
    this.size = { width, height, dsPixel };
    this.resize();
  }

  private resize(): void {
    // Half a DS pixel a texel; a phone's screen has more pixels than it can light, and shows them smaller.
    const k = Math.max(this.options.low ? 3 : 2, Math.round(this.size.dsPixel / 2));
    this.shared.uK.value = k;
    this.target?.setSize(Math.ceil(this.size.width / k), Math.ceil(this.size.height / k));
  }

  set(f: SceneLightFrame): void {
    const { camera } = f;
    const s = this.shared;
    s.tDepth.value = f.depth;
    s.tField.value = f.field;
    this.light.uViewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    s.uInverse.value.copy(this.light.uViewProjection.value).invert();
    s.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(s.uForward.value);
    s.uPersp.value = camera instanceof THREE.PerspectiveCamera;
    s.uNear.value = camera.near;
    s.uFar.value = camera.far;
    s.uTime.value = f.time;
    s.uWet.value = f.wet;
    s.tPuddles.value = f.ground.puddles;
    s.uCorner.value.copy(f.ground.corner);
    s.uSky.value.set(...f.sky);
    s.uClouds.value = f.clouds;
    const l = this.light;
    l.uAO.value = f.ao;
    l.uProjScale.value = camera.projectionMatrix.elements[5]! * (this.size.height / 2);
    l.uCanopy.value = f.canopy.amount;
    l.uCanopyShade.value.set(...f.canopy.shade);
    l.uCanopySun.value.set(...f.canopy.sun);
    l.uTarget.value.copy(f.target);
    l.uLamps.value = f.lamps.map ? f.lamps.strength : 0;
    l.tLamps.value = f.lamps.map;
    l.uLampMiddle.value.copy(f.lamps.middle);
    s.uCave.value = f.cave.heights ? f.cave.amount : 0;
    l.uTorch.value.copy(f.cave.torch);
    l.uActor.value.copy(f.cave.actor);
    l.tHeights.value = f.cave.heights;
    this.apply.uBeam.value.set(...f.canopy.beam);
    this.apply.uWater.value = f.water;
    this.apply.uGlint.value.set(...f.glint);
    this.apply.uTwinkle.value = f.twinkle;
    this.apply.uRain.value = f.rain;
    this.apply.uShine.value = f.shine;
    this.apply.uCount.value = f.people.length;
    f.people.forEach((p, i) => this.apply.uPeople.value[i]!.copy(p));
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const target = this.target!;
    this.shared.tDiffuse.value = readBuffer.texture;
    if (this.horizon && this.shared.uCave.value > 0) this.fill(renderer, this.horizon, this.horizonMaterial);
    this.fill(renderer, target, this.lightMaterial);
    this.apply.tLight.value = target.textures[0]!;
    this.apply.tMirror.value = target.textures[1] ?? null;
    this.fill(renderer, this.renderToScreen ? null : writeBuffer, this.applyMaterial);
  }

  /** Draws all of a target. Cleared first: what it held is not read back to be drawn over. */
  private fill(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null, material: THREE.Material): void {
    renderer.setRenderTarget(target);
    renderer.clear();
    this.quad.material = material;
    this.quad.render(renderer);
  }

  /** Frees targets and any materials not kept by `Programs` rehearsal. */
  disposeUnused(keep: ReadonlySet<THREE.Material>): void {
    this.target?.dispose();
    this.target = null;
    this.horizon?.dispose();
    this.horizon = null;
    this.light.tHorizon.value = null;
    this.quad.dispose();
    if (!keep.has(this.lightMaterial) && !keep.has(this.applyMaterial)) this.noise.dispose();
    if (!keep.has(this.horizonMaterial)) this.horizonMaterial.dispose();
    if (!keep.has(this.lightMaterial)) this.lightMaterial.dispose();
    if (!keep.has(this.applyMaterial)) this.applyMaterial.dispose();
  }

  override dispose(): void {
    this.disposeUnused(new Set());
  }
}

function material(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });
}
