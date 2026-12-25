import * as THREE from 'three';

/**
 * The angled camera's cutaway (enhanced visuals, enhanced/config.ts): it looks down less steeply than the DS camera,
 * so a tree's canopy, a roof or a ledge south of the player stands between the camera and the player and hides it.
 * Map and prop pixels (Materials.convert) that are nearer the camera than the player's sprite and over it on screen
 * are not drawn: a hole the size of the sprite, whose rim thins out in whole DS pixels (an ordered pattern) and takes no
 * edge marking. One shared uniform; the DS camera leaves it off (radius 0) and draws every pixel as before.
 */
export const CUTAWAY = { value: new THREE.Vector4(0, 0, 0, 0) };
/** Buffer pixels per DS pixel, the rim pattern's grain. */
export const CUTAWAY_PIXEL = { value: 1 };

/** Fragment code: the hole (x, y: centre in drawing-buffer pixels; z: radius, 0 off; w: the sprite's window depth). */
export const CUTAWAY_GLSL = /* glsl */ `
  bool cutawayRim = false;
  if (uCutaway.z > 0.0 && gl_FragCoord.z < uCutaway.w) {
    vec2 cell = floor(gl_FragCoord.xy / uCutawayPixel);
    float out_ = distance((cell + 0.5) * uCutawayPixel, uCutaway.xy) / uCutaway.z;
    ivec2 b = ivec2(mod(cell, 4.0));
    int bayer = ((b.x ^ b.y) & 1) * 8 + (b.y & 1) * 4 + ((b.x >> 1 ^ b.y >> 1) & 1) * 2 + (b.y >> 1 & 1);
    if (out_ < 0.72 + 0.5 * (float(bayer) + 0.5) / 16.0) discard;
    cutawayRim = out_ < 1.4;
  }`;

/** Fragment code after the outputs: the rim's pixels carry the mark the composite's edge marking reads. */
export const CUTAWAY_RIM_GLSL = /* glsl */ `\tif (cutawayRim) pc_fragField.b = 1.0;
`;

/** The hole's radius, in the sprite's frame sizes, around the frame's middle (a little past its feet). */
const RADIUS = 0.6;
/** The depth the hole starts at: the frame's height at this share, the sprite's upper part (its head). */
const DEPTH_AT = 0.75;

/**
 * The sprite the hole shows: its billboard's anchor (world), its frames' height and its depth lift (`slopeDepthLift`).
 * `feet` stays on the ground where the sprite sinks into mud or snow: the hole must not open in what it sank into.
 */
export interface CutawaySprite {
  feet: THREE.Vector3;
  frameSize: number;
  lift: THREE.Vector3;
}

/**
 * Places the hole over a sprite for `camera` drawing into a `width`×`height` buffer (`dsPixel` of its pixels per DS
 * pixel); null turns it off. The hole starts at the depth the sprite is drawn at: on a stair down to the north its lift
 * brings it over the landing, which is the ground at its feet and has nothing under it to show.
 */
export function placeCutaway(camera: THREE.Camera, sprite: CutawaySprite | null, width: number, height: number, dsPixel: number): void {
  CUTAWAY_PIXEL.value = Math.max(1, Math.round(dsPixel));
  const c = CUTAWAY.value;
  if (!sprite) {
    c.set(0, 0, 0, 0);
    return;
  }
  const { feet, frameSize, lift } = sprite;
  const middle = feet.clone().setY(feet.y + frameSize / 2).project(camera);
  const edge = feet.clone().setY(feet.y + frameSize / 2 + frameSize * RADIUS).project(camera);
  const head = feet.clone().setY(feet.y + frameSize * DEPTH_AT).add(lift).project(camera);
  const px = (ndc: THREE.Vector3) => new THREE.Vector2((ndc.x * 0.5 + 0.5) * width, (ndc.y * 0.5 + 0.5) * height);
  const centre = px(middle);
  c.set(centre.x, centre.y, centre.distanceTo(px(edge)), head.z * 0.5 + 0.5);
}
