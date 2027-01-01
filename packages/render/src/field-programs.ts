import * as THREE from 'three';
import { markMaterial } from './actors.ts';
import { billboardMaterial, reflectionMaterial } from './billboard.ts';
import { Composite, fieldOutputs } from './composite.ts';
import { drawnWith, type Rehearsal } from './programs.ts';
import { WeatherOverlay } from './weather.ts';

/**
 * Everything play draws in the DS look, once each (programs.ts), so that nothing on a walk (a new model, the first
 * footprint, an '!', rain) waits for its program. What only shows from a scene's first frame on links under that scene's
 * black: the ships', Spear Pillar's and the Distortion World's own materials.
 */
export function fieldPrograms(): Rehearsal[] {
  const map = new THREE.Texture();
  const out = { polygonId: 0, fog: false };
  // A blended two-sided material draws its back and then its front, each with its own program.
  const surfaces = [null, map].flatMap((m) => [
    ...[THREE.FrontSide, THREE.BackSide, THREE.DoubleSide].map((side) => new THREE.MeshBasicMaterial({ map: m, side, alphaTest: 0.5 })),
    new THREE.MeshBasicMaterial({ map: m, side: THREE.DoubleSide, transparent: true }),
  ]);
  // A character that fades is blended (actors.ts `fade`).
  const fading = Object.assign(fieldOutputs(billboardMaterial(map).material, out), { transparent: true });
  const sprites = [fieldOutputs(billboardMaterial(map).material, out), fading, fieldOutputs(reflectionMaterial(map).material, out), markMaterial(map)];
  const composite = new Composite();
  return [
    { target: composite.target, objects: [...surfaces.map((m) => drawnWith(fieldOutputs(m, out))), ...sprites.map((m) => new THREE.Sprite(m))] },
    { target: null, objects: [composite.quad, ...WeatherOverlay.rehearsal()] },
  ];
}
