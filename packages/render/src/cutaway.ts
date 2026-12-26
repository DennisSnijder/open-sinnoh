import * as THREE from 'three';

/**
 * The angled camera's cutaway (enhanced visuals, enhanced/config.ts): it looks down less steeply than the DS camera,
 * so a tree's canopy, a roof or a ledge south of the player stands between the camera and the player and hides it.
 * Map and prop pixels (Materials.convert) that are nearer the camera than the player's sprite and over it on screen
 * are not drawn: a hole the size of the sprite, whose rim thins out in whole DS pixels (an ordered pattern) and takes no
 * edge marking. One shared uniform; the DS camera leaves it off (radius 0) and draws every pixel as before.
 *
 * A cliff is a shell: it has no ground under it, and many a ledge ends where the DS camera no longer sees it. So the
 * hole is first drawn alone (`CutawayView`), and a pixel that shows nothing there is not cut: the player stands before
 * the rock then, and not before the void.
 */
export const CUTAWAY = { value: new THREE.Vector4(0, 0, 0, 0) };
/** Buffer pixels per DS pixel, the rim pattern's grain. */
export const CUTAWAY_PIXEL = { value: 1 };
/** What the hole shows (alpha below 1: nothing, or a shadow on nothing), and the drawing-buffer pixel of its corner; z 0 while that is being drawn. */
export const CUTAWAY_SHOWS = { value: null as THREE.Texture | null };
export const CUTAWAY_CORNER = { value: new THREE.Vector3() };

/** How far out the hole and its rim reach, in its radius. */
const REACH = 1.4;

/** Fragment code: the hole (x, y: centre in drawing-buffer pixels; z: radius, 0 off; w: the sprite's window depth). */
export const CUTAWAY_GLSL = /* glsl */ `
  bool cutawayRim = false;
  if (uCutaway.z > 0.0 && gl_FragCoord.z < uCutaway.w) {
    vec2 cell = floor(gl_FragCoord.xy / uCutawayPixel);
    float out_ = distance((cell + 0.5) * uCutawayPixel, uCutaway.xy) / uCutaway.z;
    ivec2 b = ivec2(mod(cell, 4.0));
    int bayer = ((b.x ^ b.y) & 1) * 8 + (b.y & 1) * 4 + ((b.x >> 1 ^ b.y >> 1) & 1) * 2 + (b.y >> 1 & 1);
    bool shows = uCutawayCorner.z == 0.0 || texelFetch(uCutawayShows, ivec2(gl_FragCoord.xy - uCutawayCorner.xy), 0).a > 0.99;
    if (shows && out_ < 0.72 + 0.5 * (float(bayer) + 0.5) / 16.0) discard;
    cutawayRim = shows && out_ < ${REACH.toFixed(1)};
  }`;

/** Fragment code after the outputs: the rim's pixels carry the mark the composite's edge marking reads. */
export const CUTAWAY_RIM_GLSL = /* glsl */ `\tif (cutawayRim) pc_fragField.b = 1.0;
`;

/** The hole drawn alone, as large as it is on the screen: the field as the camera sees it past everything nearer than the player. */
export class CutawayView {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });

  /** Draws it for the hole `placeCutaway` has placed; `camera` draws into a `width`×`height` buffer. */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, width: number, height: number): void {
    const hole = CUTAWAY.value;
    const placed = hole.clone();
    // In steps, so a walking player's hole keeps its buffer.
    const size = Math.ceil((2 * REACH * placed.z) / 64) * 64;
    if (this.target.width < size) this.target.setSize(size, size);
    const { width: side } = this.target;
    const [x, y] = [Math.round(placed.x - side / 2), Math.round(placed.y - side / 2)];
    CUTAWAY_CORNER.value.set(x, y, 0);
    CUTAWAY_SHOWS.value = null;
    // Everything nearer than the player is cut, all over it.
    hole.set(side / 2, side / 2, side * 4, placed.w);
    camera.setViewOffset(width, height, x, height - y - side, side, side);
    renderer.setRenderTarget(this.target);
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setClearAlpha(alpha);
    camera.clearViewOffset();
    hole.copy(placed);
    CUTAWAY_CORNER.value.z = 1;
    CUTAWAY_SHOWS.value = this.target.texture;
  }

  dispose(): void {
    this.target.dispose();
  }
}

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
