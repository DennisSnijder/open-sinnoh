import * as THREE from 'three';
import type { Figure } from './cutaway.ts';
import { actorPixels, DS_NEARER } from './draw-order.ts';
import { patch } from './patch.ts';

/**
 * Billboard depth. The DS draws characters on a camera-facing quad (SBC `BB`) with plain depth: every pixel has
 * the depth of the anchor (the quad's bottom edge), as if the quad leaned far back with the camera pitch. Drawn as
 * is, its top cuts into a wall right behind the character, and its low pixels sink to the ground, where our texture
 * cards (cards.ts) stand on the same plane. So each fragment takes the depth of a plane through the anchor that
 * leans back less (`BILLBOARD_LEAN` per unit up) and stands upright `BILLBOARD_BACK` units north of the anchor,
 * through the character's own position: walls and furniture north of it stay behind, stair rails and counters south
 * of the anchor stay in front, and a surface that leans back from the tile south over the anchor still covers the
 * whole sprite, as on the DS (Pastoria City's face-in-hole board shows only the face of a character behind it).
 */

/** The lean of the depth plane: world units north per unit up. It reaches `BILLBOARD_BACK` halfway up a 32-unit character. */
export const BILLBOARD_LEAN = 6 / 16;
/** How much of the way back to its own depth a sprite's pixel stands before the height of a ceiling: two characters under one deck keep their order there. */
const UNDER_CEILING = 0.03;
/** How far north of the anchor the depth plane stands upright (the DS anchor is 6 units south of the object). */
export const BILLBOARD_BACK = 6;

/** `view` moved along its ray to where its window depth is `DS_NEARER` nearer. */
function nearerBy(view: THREE.Vector3, projection: THREE.Matrix4, orthographic: boolean): THREE.Vector3 {
  if (orthographic) return view.clone().setZ(view.z + DS_NEARER.value);
  const [scale, offset] = [projection.elements[10]!, projection.elements[14]!];
  return view.clone().multiplyScalar(offset / (offset + DS_NEARER.value * scale));
}

/**
 * Normalized depth (0 near … 1 far, the default depth range) of a billboard fragment: where the view ray through
 * `view` (a view-space point) meets the plane leaning back from `anchor` (world), or the upright plane
 * `BILLBOARD_BACK` north of it if that is nearer, or the DS's own depth (its anchor's, `DS_NEARER`) if that is; under a ceiling at `ceilingY`, at that height (`UNDER_CEILING`), but never behind the DS's. Mirrors the
 * shader in `billboardMaterial`; exported for tests.
 */
export function billboardDepth(view: THREE.Vector3, anchor: THREE.Vector3, viewMatrix: THREE.Matrix4, projection: THREE.Matrix4, orthographic: boolean, ceilingY = Infinity): number {
  const origin = orthographic ? view.clone() : new THREE.Vector3();
  const dir = orthographic ? new THREE.Vector3(0, 0, -1) : view.clone();
  const meet = (normal: THREE.Vector3, point: THREE.Vector3) => {
    const n = normal.clone().transformDirection(viewMatrix);
    const c = n.dot(point.clone().applyMatrix4(viewMatrix));
    return origin.clone().addScaledVector(dir, (c - n.dot(origin)) / n.dot(dir));
  };
  const p = meet(new THREE.Vector3(0, BILLBOARD_LEAN, 1), anchor);
  const back = meet(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, anchor.z - BILLBOARD_BACK));
  if (back.z > p.z) p.copy(back);
  const deep = anchor.clone().applyMatrix4(viewMatrix).z;
  const quad = nearerBy(orthographic ? view.clone().setZ(deep) : view.clone().multiplyScalar(deep / view.z), projection, orthographic);
  if (quad.z > p.z) p.copy(quad);
  if (Number.isFinite(ceilingY)) {
    const up = new THREE.Vector3(0, 1, 0).transformDirection(viewMatrix);
    const top = up.dot(new THREE.Vector3(0, ceilingY, 0).applyMatrix4(viewMatrix));
    if (up.dot(p) > top) {
      p.lerp(origin.clone().addScaledVector(dir, (top - up.dot(origin)) / up.dot(dir)), 1 - UNDER_CEILING);
      if (quad.z > p.z) p.copy(quad);
    }
  }
  const clip = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(projection);
  return (clip.z / clip.w) * 0.5 + 0.5;
}

/** A surface off the floor that a sprite stands on: its outward unit normal and its distance along it (world). */
export type Upright = { normal: THREE.Vector3; at: number };

/** The most a sprite on a wall or the ceiling comes forward (view units): its frame. */
const UPRIGHT_REACH = 32;
/** How far off the surface it is drawn at least (world units): the walls stand on the tile's edge, give or take a little. */
const UPRIGHT_GAP = 2;

/**
 * The Distortion World surface under a sprite turned by `roll` degrees at `p` (its object's position): the west wall
 * (90), the east wall (270), half a tile to that side, or the ceiling, two tiles up. In a jump between them, the nearest.
 */
export function uprightAt(roll: number, p: THREE.Vector3, out: Upright): void {
  const turn = ((roll % 360) + 360) % 360;
  if (Math.abs(turn - 180) < 45) {
    out.normal.set(0, -1, 0);
    out.at = -(p.y + 32) + UPRIGHT_GAP;
  } else if (turn < 180) {
    out.normal.set(1, 0, 0);
    out.at = p.x - 8 + UPRIGHT_GAP;
  } else {
    out.normal.set(-1, 0, 0);
    out.at = -(p.x + 8) + UPRIGHT_GAP;
  }
}

/**
 * The view depth (z, negative ahead) of a fragment at `view` of a sprite on `upright`: the quad's own, but where the
 * quad runs into the surface, the surface's (no more than `UPRIGHT_REACH` nearer), so the surface a character stands on
 * never hides it. Mirrors the shader in `billboardMaterial`; exported for tests.
 */
export function uprightDepth(view: THREE.Vector3, upright: Upright, viewMatrix: THREE.Matrix4, orthographic: boolean): number {
  const origin = orthographic ? view.clone().setZ(0) : new THREE.Vector3();
  const dir = orthographic ? new THREE.Vector3(0, 0, -1) : view.clone();
  const n = upright.normal.clone().transformDirection(viewMatrix);
  const c = n.dot(upright.normal.clone().multiplyScalar(upright.at).applyMatrix4(viewMatrix));
  if (n.dot(view) >= c || n.dot(dir) >= 0) return view.z;
  return Math.min(origin.z + (dir.z * (c - n.dot(origin))) / n.dot(dir), view.z + UPRIGHT_REACH);
}

/** How far toward the camera (world units, along the ground) `slopeDepthLift` follows the ground. */
const SLOPE_REACH = 96;
/** The ground's sample spacing for `slopeDepthLift`, and the most a sample may rise or fall past the last one. */
const SLOPE_STEP = 4;
const SLOPE_RISE = 8;

/**
 * Where a billboard's depth anchor moves on ground that rises toward the camera (a stair down to the north under the
 * angled camera): the offset along `toCamera` (unit, from `anchor` toward the eye) to the point past the last stretch
 * of ground that hides the anchor, or zero. `heightsAt` gives the surface heights at a point (the terrain's and the
 * map model's floors and steps; none where actors cannot walk). The ground is followed from the actor's own height
 * `startY` while it runs on without a step: at each sample, the highest surface within `SLOPE_RISE` of the last one
 * (a terrain stair, a stair model on flat terrain, the landing past it; not a wall, a cliff or a bridge overhead), so
 * walls and cliffs still hide the sprite. The DS camera looks down steeper than any stair rises, and on the DS the
 * sprite stands over the stair it is on: the lifted depth keeps it in front of the steps under the angled camera too
 * (the renderer lifts only there).
 *
 * Ground that runs up to just below `ceiling`, the height of a deck over the sprite, is no stair it stands on but what holds the deck up (the
 * cliff at the end of Route 205's bridge): nothing is lifted. Lifted, the sprite counted as over the deck it is drawn under,
 * and the cutaway left that deck in place.
 */
export function slopeDepthLift(anchor: THREE.Vector3, toCamera: THREE.Vector3, startY: number, heightsAt: (x: number, z: number, current: number) => readonly number[], ceiling = Infinity): THREE.Vector3 {
  const lift = new THREE.Vector3();
  const flat = Math.hypot(toCamera.x, toCamera.z);
  if (flat < 1e-6) return lift;
  const rise = toCamera.y / flat;
  let ground = startY;
  let last = -1;
  for (let s = 0; s <= SLOPE_REACH; s += SLOPE_STEP) {
    // The first sample lies a few units off the actor's own position (the anchor stands south of it).
    const reach = s === 0 ? 1.5 * SLOPE_RISE : SLOPE_RISE;
    let next = -Infinity;
    for (const y of heightsAt(anchor.x + (toCamera.x / flat) * s, anchor.z + (toCamera.z / flat) * s, ground)) if (Math.abs(y - ground) <= reach && y > next) next = y;
    if (next === -Infinity) break;
    if (next >= ceiling - SLOPE_RISE) return lift;
    ground = next;
    if (ground > anchor.y + rise * s + 0.5) last = s;
  }
  if (last < 0) return lift;
  return lift.copy(toCamera).multiplyScalar((last + SLOPE_STEP) / flat);
}

/**
 * A sprite material whose fragments take the billboard depth (`billboardDepth`: the sprite's position is the anchor,
 * `anchorZ.value` its z, `depthLift.value` a world offset of the lean plane's anchor: `slopeDepthLift`), or, with `plain.value` 1, that
 * of a sprite on a Distortion World wall or ceiling (`uprightDepth`, on `upright`), where no upright plane stands behind it.
 * No fragment lies deeper than on the DS, whose quad has its anchor's depth all over and is drawn nearer (`DS_NEARER`): what
 * stands low before a character leaves its legs in sight, and deep snow its chest. With `rider.value` 1 the plane itself comes
 * nearer, with the mount it sits on.
 * The material colour is the billboard's lit colour (lighting.ts billboardLight), modulating the texture.
 * It is opaque (alpha-tested, not blended), like the DS quad (alpha 31): its pixels write their own
 * polygon ID to the field target, so edge marking outlines the sprite and never draws the edges of
 * the geometry behind it across the sprite.
 */
export function billboardMaterial(map: THREE.Texture): { material: THREE.SpriteMaterial; anchorZ: { value: number }; depthLift: { value: THREE.Vector3 }; plain: { value: number }; upright: { value: Upright }; paletteDarkness: { value: number }; ceilingY: { value: number }; ceilingMin: { value: THREE.Vector3 }; ceilingMax: { value: THREE.Vector3 }; rider: { value: number } } {
  const anchorZ = { value: 0 };
  const depthLift = { value: new THREE.Vector3() };
  const plain = { value: 0 };
  const upright = { value: { normal: new THREE.Vector3(1, 0, 0), at: 0 } };
  const paletteDarkness = { value: 0 };
  const ceilingY = { value: 1e9 };
  const ceilingMin = { value: new THREE.Vector3(-1e9, -1e9, -1e9) };
  const ceilingMax = { value: new THREE.Vector3(1e9, 1e9, 1e9) };
  const rider = { value: 0 };
  const material = actorPixels(new THREE.SpriteMaterial({ map, alphaTest: 0.5, transparent: false }));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uAnchorZ = anchorZ;
    shader.uniforms.uDepthLift = depthLift;
    shader.uniforms.uNearer = DS_NEARER;
    shader.uniforms.uRider = rider;
    shader.uniforms.uPlain = plain;
    shader.uniforms.uUpright = upright;
    shader.uniforms.uPaletteDarkness = paletteDarkness;
    shader.uniforms.uCeilingY = ceilingY;
    shader.uniforms.uCeilingMin = ceilingMin;
    shader.uniforms.uCeilingMax = ceilingMax;
    const vertex = patch(shader.vertexShader, 'void main() {', 'uniform vec3 uDepthLift;\nvarying vec3 vBillboardView;\nvarying vec3 vAnchorView;\nvoid main() {');
    shader.vertexShader = patch(vertex, 'gl_Position = projectionMatrix * mvPosition;', 'gl_Position = projectionMatrix * mvPosition;\n\tvBillboardView = mvPosition.xyz;\n\tvAnchorView = ( modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz + ( viewMatrix * vec4( uDepthLift, 0.0 ) ).xyz;');
    // The palette darkens before the texel modulates the billboard's lit colour (the material colour).
    const texel = patch(shader.fragmentShader, '#include <map_fragment>', `
      vec4 sampledDiffuseColor = texture2D( map, vMapUv );
      if (uPaletteDarkness > 0.0) {
        vec3 base = floor(sampledDiffuseColor.rgb * 31.0 + 0.5);
        sampledDiffuseColor.rgb = floor(base * (16.0 - uPaletteDarkness) / 16.0) / 31.0;
      }
      diffuseColor *= sampledDiffuseColor;`);
    const declared = patch(texel, 'void main() {', `uniform float uPaletteDarkness;\nuniform mat4 projectionMatrix;\nuniform float uAnchorZ;\nuniform float uPlain;\nuniform float uNearer;\nuniform float uRider;\nstruct Upright { vec3 normal; float at; };\nuniform Upright uUpright;\nuniform float uCeilingY;\nuniform vec3 uCeilingMin;\nuniform vec3 uCeilingMax;\nvarying vec3 vBillboardView;\nvarying vec3 vAnchorView;
// \`view\` moved along its ray to where its window depth is \`uNearer\` nearer (draw-order.ts).
vec3 nearerBy( vec3 view ) {
	return isOrthographic ? view + vec3( 0.0, 0.0, uNearer ) : view * ( projectionMatrix[3][2] / ( projectionMatrix[3][2] + uNearer * projectionMatrix[2][2] ) );
}
void main() {`);
    shader.fragmentShader = patch(
      declared,
      '#include <alphatest_fragment>',
      `#include <alphatest_fragment>
	vec3 rayO = isOrthographic ? vBillboardView : vec3( 0.0 );
	vec3 rayD = isOrthographic ? vec3( 0.0, 0.0, - 1.0 ) : vBillboardView;
	vec3 leanN = ( viewMatrix * vec4( 0.0, ${BILLBOARD_LEAN.toFixed(6)}, 1.0, 0.0 ) ).xyz;
	vec3 hit = rayO + rayD * ( ( dot( leanN, vAnchorView ) - dot( leanN, rayO ) ) / dot( leanN, rayD ) );
	vec3 planeN = ( viewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz;
	float planeC = dot( planeN, ( viewMatrix * vec4( 0.0, 0.0, uAnchorZ - ${BILLBOARD_BACK.toFixed(1)}, 1.0 ) ).xyz );
	vec3 back = rayO + rayD * ( ( planeC - dot( planeN, rayO ) ) / dot( planeN, rayD ) );
	if ( back.z > hit.z ) hit = back;
	// The DS's own depth of it, that of its anchor all over, nearer: at the feet that is in front of the plane above.
	vec3 quad = nearerBy( vBillboardView );
	if ( uRider > 0.5 ) hit = nearerBy( hit );
	else if ( quad.z > hit.z ) hit = quad;
	vec3 up = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
	float ceilingC = dot( up, ( viewMatrix * vec4( 0.0, uCeilingY, 0.0, 1.0 ) ).xyz );
	if ( dot( up, hit ) > ceilingC ) {
		mat3 viewToWorld = transpose( mat3( viewMatrix ) );
		vec3 worldO = viewToWorld * ( rayO - ( viewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz );
		vec3 worldD = viewToWorld * rayD;
		// A tiny signed direction keeps axis-aligned rays finite for the slab test.
		worldD = ( step( vec3( 0.0 ), worldD ) * 2.0 - 1.0 ) * max( abs( worldD ), vec3( 1e-8 ) );
		vec3 t0 = ( uCeilingMin - worldO ) / worldD;
		vec3 t1 = ( uCeilingMax - worldO ) / worldD;
		vec3 enter = min( t0, t1 ), leave = max( t0, t1 );
		if ( min( leave.x, min( leave.y, leave.z ) ) >= max( enter.x, max( enter.y, enter.z ) ) ) {
			hit = mix( rayO + rayD * ( ( ceilingC - dot( up, rayO ) ) / dot( up, rayD ) ), hit, ${UNDER_CEILING.toFixed(2)} );
			// Never behind the DS's own depth: a counter north of a character beside it is no deck over its head.
			if ( uRider < 0.5 && quad.z > hit.z ) hit = quad;
		}
	}
	if ( uPlain > 0.5 ) {
		hit = vBillboardView;
		vec3 n = ( viewMatrix * vec4( uUpright.normal, 0.0 ) ).xyz;
		float c = dot( n, ( viewMatrix * vec4( uUpright.normal * uUpright.at, 1.0 ) ).xyz );
		vec3 o = isOrthographic ? vec3( hit.xy, 0.0 ) : vec3( 0.0 );
		if ( dot( n, hit ) < c && dot( n, rayD ) < 0.0 ) hit.z = min( o.z + rayD.z * ( c - dot( n, o ) ) / dot( n, rayD ), hit.z + ${UPRIGHT_REACH.toFixed(1)} );
		hit = nearerBy( hit );
	}
	vec4 hitClip = projectionMatrix * vec4( hit, 1.0 );
	gl_FragDepth = ( hitClip.z / hitClip.w ) * 0.5 + 0.5;`,
    );
  };
  return { material, anchorZ, depthLift, plain, upright, paletteDarkness, ceilingY, ceilingMin, ceilingMax, rider };
}

/**
 * A reflection's sprite material: its fragments take the depth of the plane at world y = `groundY.value` (where the
 * ray through the fragment meets that plane), just under the ground the character stands on. The opaque ground and
 * whatever stands on it hide the reflection; a water bed under that plane never does (actors.ts REFLECTS).
 */
export function reflectionMaterial(map: THREE.Texture): { material: THREE.SpriteMaterial; groundY: { value: number } } {
  const groundY = { value: 0 };
  const material = new THREE.SpriteMaterial({ map, alphaTest: 0.5, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundY = groundY;
    shader.vertexShader = patch(
      patch(shader.vertexShader, 'void main() {', 'varying vec3 vPlaneView;\nvoid main() {'),
      'gl_Position = projectionMatrix * mvPosition;', 'gl_Position = projectionMatrix * mvPosition;\n\tvPlaneView = mvPosition.xyz;',
    );
    shader.fragmentShader = patch(
      patch(shader.fragmentShader, 'void main() {', 'uniform mat4 projectionMatrix;\nuniform float uGroundY;\nvarying vec3 vPlaneView;\nvoid main() {'),
      '#include <alphatest_fragment>',
      `#include <alphatest_fragment>
	vec3 planeN = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
	float planeC = dot( planeN, ( viewMatrix * vec4( 0.0, uGroundY, 0.0, 1.0 ) ).xyz );
	vec3 rayO = isOrthographic ? vPlaneView : vec3( 0.0 );
	vec3 rayD = isOrthographic ? vec3( 0.0, 0.0, - 1.0 ) : vPlaneView;
	vec3 hit = rayO + rayD * ( ( planeC - dot( planeN, rayO ) ) / dot( planeN, rayD ) );
	vec4 hitClip = projectionMatrix * vec4( hit, 1.0 );
	gl_FragDepth = ( hitClip.z / hitClip.w ) * 0.5 + 0.5;`,
    );
  };
  return { material, groundY };
}

/** A model node the DS turns to face the camera (SBC BB: `full`; BBY: `y`), from glTF `extras.lantern.billboard`. */
export type NodeBillboard = 'full' | 'y';

/**
 * The world matrix of a billboard node (G3D SBC BB / BBY) from its unturned one: its world position and axis scales,
 * turned to the camera (world rotation `camera`). `full` takes the camera's rotation, so the node's local axes are the
 * view's; `y` keeps the node's world Y axis and turns about it until its Z axis points as near the viewer as it can.
 */
export function billboardMatrix(world: THREE.Matrix4, mode: NodeBillboard, camera: THREE.Quaternion, out = new THREE.Matrix4()): THREE.Matrix4 {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  world.decompose(position, rotation, scale);
  if (mode === 'full') return out.compose(position, camera, scale);
  const y = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation);
  const toViewer = new THREE.Vector3(0, 0, 1).applyQuaternion(camera);
  const z = toViewer.addScaledVector(y, -toViewer.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return out.makeBasis(x.multiplyScalar(scale.x), y.multiplyScalar(scale.y), z.multiplyScalar(scale.z)).setPosition(position);
}

/** The billboard mode of a node loaded from glTF (`extras.lantern.billboard`), if any. */
export function nodeBillboard(node: THREE.Object3D): NodeBillboard | undefined {
  return (node.userData.lantern as { billboard?: NodeBillboard } | undefined)?.billboard;
}

/**
 * Turns the billboard nodes under `root` to the camera whenever they are drawn: each mesh of a node (itself, its
 * primitives, their translucent parts) takes the node's `billboardMatrix` for the camera it is drawn with. The nodes
 * under it turn with it, as the DS's matrix stack has it for the one model with any (the light over Spear Pillar;
 * the importer rejects them in the field's models).
 */
export function faceCameraNodes(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mode = nodeBillboard(node);
    if (!mode) return;
    const nodeWorld = new THREE.Matrix4();
    const camera = new THREE.Quaternion();
    node.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.onBeforeRender = (_renderer, _scene, view) => {
        nodeWorld.multiplyMatrices(node.parent!.matrixWorld, node.matrix);
        billboardMatrix(nodeWorld, mode, view.getWorldQuaternion(camera), mesh.matrixWorld);
        const local: THREE.Matrix4[] = [];
        for (let p: THREE.Object3D = mesh; p !== node; p = p.parent!) local.unshift(p.matrix);
        for (const m of local) mesh.matrixWorld.multiply(m);
      };
    });
  });
}

/** The feet stand this many rows deep in the ground taken for theirs, so that no light shows between them and their shadow. */
const OVERLAP = 1;

/**
 * What a sprite's frame stands on: the empty rows under its feet, and how far feet reach from the middle (pixels) in the
 * widest frame of its picture. That is one number for a character: its shadow does not change its slant with each step.
 */
export interface Footing {
  empty: number;
  reach: number;
}

/** The footing of each frame of an atlas of `size` squares (`rgba`: its bytes); a frame without a pixel stands on its edge. */
export function footings(rgba: ArrayLike<number>, width: number, height: number, size: number): Footing[] {
  const out: Footing[] = [];
  for (let top = 0; top + size <= height; top += size)
    for (let left = 0; left + size <= width; left += size) {
      const reach = (row: number) => Math.max(0, ...Array.from({ length: size }, (_, x) => (rgba[((top + size - 1 - row) * width + left + x) * 4 + 3]! > 127 ? Math.abs(x + 0.5 - size / 2) : 0)));
      let empty = 0;
      while (empty < size && !reach(empty)) empty++;
      out.push(empty === size ? { empty: 0, reach: 0 } : { empty, reach: Math.max(reach(empty), reach(Math.min(size - 1, empty + 1)), reach(Math.min(size - 1, empty + 2))) });
    }
  const reach = Math.max(0, ...out.map((f) => f.reach));
  return out.map(({ empty }) => ({ empty, reach }));
}

/** What is drawn in the frames of an atlas of `size` squares (`rgba`: its bytes), all of them together: one figure for a character, whatever step it is at. */
export function figureOf(rgba: ArrayLike<number>, width: number, height: number, size: number): Figure {
  const out = { low: size, top: 0, half: 0 };
  for (let y = 0; y < height - (height % size); y++)
    for (let x = 0; x < width - (width % size); x++) {
      if (rgba[(y * width + x) * 4 + 3]! <= 127) continue;
      const row = size - 1 - (y % size);
      out.low = Math.min(out.low, row);
      out.top = Math.max(out.top, row + 1);
      out.half = Math.max(out.half, Math.abs((x % size) + 0.5 - size / 2) + 0.5);
    }
  return out;
}

/**
 * The ground (at `anchor`'s height) behind the lowest filled row of a sprite whose frame stands on `anchor`: the sprite
 * faces the camera, so every row above its anchor covers ground further back, more of it the flatter the camera looks.
 */
export function feetOnGround(camera: THREE.Camera, anchor: THREE.Vector3, empty: number): THREE.Vector3 {
  const seen = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(empty + OVERLAP).add(anchor).project(camera);
  const from = new THREE.Vector3(seen.x, seen.y, -1).unproject(camera);
  const to = new THREE.Vector3(seen.x, seen.y, 0.5).unproject(camera);
  return from.lerp(to, (anchor.y - from.y) / (to.y - from.y));
}
