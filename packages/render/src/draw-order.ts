import * as THREE from 'three';

/**
 * How much nearer in depth than it stands the DS draws every field effect and every character: fieldmap.c moves its
 * projection's depth by 4 times the projection's own depth scale while it draws them, about 10 units with the usual camera.
 * Their place on the screen stays. So the surf mount shows over the water it lies in, a flat shadow over the slope that
 * rises out of it, Hearthome Gym's symbols from under the floor and its beams on the wall they reach, and an item's upper part over deep snow.
 */
export const DS_NEARER = { value: 4 };
/** Of everything else. */
export const AS_IT_STANDS = { value: 0 };

/**
 * The DS's polygon ID rule for translucent pixels (GBATEK "DS 3D Polygon Attributes", polygon ID): a translucent
 * pixel is not drawn over a translucent pixel of the same polygon ID, so overlapping translucent polygons of one ID
 * blend once. The stencil holds ID + 1 of the last translucent pixel drawn (0: none, cleared each frame; opaque
 * pixels are all drawn before translucent ones).
 */
export function translucentId<M extends THREE.Material>(material: M, polygonId: number): M {
  material.stencilWrite = true;
  material.stencilRef = polygonId + 1;
  material.stencilFunc = THREE.NotEqualStencilFunc;
  material.stencilFuncMask = 0xff;
  material.stencilWriteMask = 0xff;
  material.stencilFail = THREE.KeepStencilOp;
  material.stencilZFail = THREE.KeepStencilOp;
  material.stencilZPass = THREE.ReplaceStencilOp;
  return material;
}

/** The polygon ID of the characters' shadows. No translucent polygon of the DS's field uses it: shadows that cross darken the ground once. */
const SHADOW_ID = 62;

/** A shadow: never over a character (`actorPixels`), which a deck overhead may put deeper than the DS does (billboard.ts). */
export const underActors = <M extends THREE.Material>(material: M): M => translucentId(material, SHADOW_ID);

/** A character's pixels, kept clear of shadows. Drawn after the opaque map (`ACTOR_ORDER`), or the land in front of one would keep its mark. */
export function actorPixels<M extends THREE.Material>(material: M): M {
  underActors(material).stencilFunc = THREE.AlwaysStencilFunc;
  return material;
}

/** The characters' render order among the opaque parts. */
export const ACTOR_ORDER = 1;
