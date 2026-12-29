import * as THREE from 'three';

/** Full-screen passes of the enhanced post chain (ShaderPass shaders: `tDiffuse` is the chain's input). */

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Linear view depth from the field's depth buffer (perspective or orthographic). */
const LINEAR = /* glsl */ `
uniform sampler2D tDepth;
uniform float uNear;
uniform float uFar;
uniform bool uPersp;
float linearDepth(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  return uPersp ? uNear * uFar / (uFar - d * (uFar - uNear)) : uNear + d * (uFar - uNear);
}`;

/**
 * The chain's picture, and the bloom's halos over it where this is the first pass after the bloom (`uBlooms`): added as they
 * are read, not by a pass over the whole picture of their own.
 */
const PICTURE = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tBloom;
uniform bool uBlooms;
vec4 picture(vec2 uv) {
  vec4 c = texture2D(tDiffuse, uv);
  if (uBlooms) c.rgb += texture2D(tBloom, uv).rgb;
  return c;
}`;

const pictureUniforms = () => ({ tDiffuse: { value: null as THREE.Texture | null }, tBloom: { value: null as THREE.Texture | null }, uBlooms: { value: false } });

const depthUniforms = () => ({ tDepth: { value: null as THREE.Texture | null }, uNear: { value: 1 }, uFar: { value: 1000 }, uPersp: { value: true } });

/**
 * Golden-hour light: soft shafts fanning from the sun's side and a glare on that side, with the sun outside the frame
 * (time.ts `sunSide`). No lens flare: its discs stood still on the picture like dirt on the glass. The shafts are a
 * function of the angle and distance from the sun alone: a radial scatter of the frame's bright pixels (GPU Gems 3)
 * dragged every lit window, lamp and white roof into a streak toward the sun, as this top-down view has no sky to
 * scatter from.
 */
export const SUN_SHADER = {
  name: 'EnhancedSun',
  uniforms: { ...pictureUniforms(), uSun: { value: new THREE.Vector2(0.5, 1.2) }, uIntensity: { value: 0 }, uColor: { value: new THREE.Color(1, 0.8, 0.5) }, uAspect: { value: 1 } },
  vertexShader: VERTEX,
  fragmentShader: /* glsl */ `
${PICTURE}
uniform vec2 uSun;
uniform float uIntensity;
uniform vec3 uColor;
uniform float uAspect;
varying vec2 vUv;
void main() {
  vec4 base = picture(vUv);
  vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
  float dist = length(d);
  float a = atan(d.y, d.x);
  // Uneven beams: two incommensurate fans, squared so the gaps stay dark.
  float beams = (0.5 + 0.5 * sin(a * 29.0)) * (0.55 + 0.45 * sin(a * 11.0 + 1.7));
  vec3 rays = uColor * uIntensity * 0.16 * beams * beams * exp(-dist * 1.3);
  vec3 glare = uColor * uIntensity * 0.28 * exp(-dist * 1.8);
  gl_FragColor = vec4(base.rgb + rays + glare, base.a);
}`,
};

const dofUniforms = () => ({ ...depthUniforms(), uDir: { value: new THREE.Vector2() }, uTexel: { value: new THREE.Vector2() }, uFocusY: { value: 0.5 }, uFocusZ: { value: 500 }, uBand: { value: 0.24 }, uMaxR: { value: 6 } });

/**
 * Tilt-shift depth of field, one direction a time (horizontal, then vertical). The circle of confusion is
 * the larger of the screen distance from the focus band (the player's row) and the depth distance from the player,
 * so the far top and near bottom of the frame blur like a photographed miniature. 13 taps, weighted against
 * pulling sharp pixels into blurred ones. `LOW` (phones) blurs once instead: 8 taps on a disc.
 */
const DOF = /* glsl */ `
uniform vec2 uDir;
uniform vec2 uTexel;
uniform float uFocusY;
uniform float uFocusZ;
uniform float uBand;
uniform float uMaxR;
${LINEAR}
float coc(vec2 uv) {
  float dz = abs(linearDepth(uv) - uFocusZ) / uFocusZ;
  float depth = smoothstep(0.08, 0.6, dz);
  float tilt = smoothstep(uBand, uBand + 0.32, abs(uv.y - uFocusY));
  return max(depth * 0.8, tilt);
}
vec4 blurred(vec2 at) {
  float c = coc(at);
  vec4 base = picture(at);
  if (c < 0.02) return base;
#ifdef LOW
  vec3 sum = base.rgb;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.39996;
    vec2 o = vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 8.0) * c * uMaxR * 0.7;
    sum += picture(at + o * uTexel).rgb;
  }
  return vec4(sum / 9.0, base.a);
#else
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = -6; i <= 6; i++) {
    float t = float(i) / 6.0;
    vec2 uv = at + uDir * t * c * uMaxR;
    float w = exp(-t * t * 2.0) * mix(0.15, 1.0, smoothstep(0.0, c, coc(uv)));
    acc += picture(uv).rgb * w;
    wsum += w;
  }
  return vec4(acc / wsum, base.a);
#endif
}`;

/** The first half of the depth of field; the grade's pass does the other (`FOCUS`), and on phones all of it. */
export const DOF_SHADER = {
  name: 'EnhancedDof',
  uniforms: { ...pictureUniforms(), ...dofUniforms() },
  vertexShader: VERTEX,
  fragmentShader: /* glsl */ `
${PICTURE}
varying vec2 vUv;
${DOF}
void main() { gl_FragColor = blurred(vUv); }`,
};

/** Colour grading, the sunset tint (stronger toward the frame's top, the far side) and a vignette; the chain's last pass, which with `FOCUS` blurs too (`DOF`). */
export const GRADE_SHADER = {
  name: 'EnhancedGrade',
  uniforms: {
    ...pictureUniforms(),
    ...dofUniforms(),
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uLift: { value: new THREE.Vector3() },
    uSat: { value: 1 },
    uContrast: { value: 1 },
    uExposure: { value: 1 },
    uCalm: { value: 0 },
    uVignette: { value: 0 },
    uSunset: { value: new THREE.Vector3(1, 1, 1) },
    uSunsetAmt: { value: 0 },
  },
  vertexShader: VERTEX,
  fragmentShader: /* glsl */ `
${PICTURE}
uniform vec3 uGain;
uniform vec3 uLift;
uniform float uSat;
uniform float uContrast;
uniform float uExposure;
uniform float uCalm;
uniform float uVignette;
uniform vec3 uSunset;
uniform float uSunsetAmt;
varying vec2 vUv;
#ifdef FOCUS
${DOF}
#endif
void main() {
#ifdef FOCUS
  vec4 base = blurred(vUv);
#else
  vec4 base = picture(vUv);
#endif
  vec3 c = base.rgb * uExposure * uGain;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, uSat);
  c = clamp((c - 0.5) * uContrast + 0.5, 0.0, 1.0);
  float top = max(c.r, max(c.g, c.b));
  float calm = uCalm * (top - min(c.r, min(c.g, c.b))) * smoothstep(0.6, 1.0, top);
  c = mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), 0.16 * calm) * (1.0 - 0.1 * calm);
  c += uLift * (1.0 - c);
  c = mix(c, c * uSunset, uSunsetAmt * (0.45 + 0.55 * vUv.y));
  float v = smoothstep(0.95, 0.3, length((vUv - 0.5) * vec2(1.0, 0.85)) * 1.15);
  c *= mix(1.0, v, uVignette);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,
};
