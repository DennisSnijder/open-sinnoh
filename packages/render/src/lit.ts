import * as THREE from 'three';
import type { Geometry, Numbers } from './bake/geometry.ts';
import type { OpenSinnohExtras } from './bake/material-key.ts';
import { lightGeometry, vertexColors, type Lit, type MaterialSource } from './bake/vertex-light.ts';
import type { LightTemplate } from './lighting.ts';

export type { Lit, MaterialSource } from './bake/vertex-light.ts';

/** `lightGeometry` (bake/vertex-light.ts) for a loaded model's geometry, whose colours and normals it changes. */
export function lightMesh(material: THREE.Material, geometry: THREE.BufferGeometry, world: THREE.Matrix4 | null, template: LightTemplate, view: THREE.Quaternion, source: MaterialSource): Lit | null {
  const plain: Geometry = Object.fromEntries(Object.entries(geometry.attributes).map(([name, a]) => [name, { array: a.array as Numbers, itemSize: a.itemSize, normalized: a.normalized }]));
  const lit = lightGeometry(material.name, (material.userData.lantern ?? {}) as OpenSinnohExtras, plain, world && world.elements, template, view, source);
  if (lit) geometry.setAttribute('color', new THREE.BufferAttribute(plain.color!.array, 3));
  geometry.deleteAttribute('normal');
  return lit;
}

/**
 * A copy of a lit object that shares its meshes' geometry, and so their vertex colours: relighting `root` recolours
 * every copy. The copies carry no `Lit` of their own (Object3D.clone copies userData through JSON, which would turn
 * the stored normals into plain objects), so a scene relight leaves them to `root`'s.
 */
export function sharedLightClone(root: THREE.Object3D): THREE.Object3D {
  const copy = root.clone();
  copy.traverse((o) => delete o.userData.lit);
  return copy;
}

/** Recomputes the vertex colours of every lit mesh under `root` for another template. */
export function relight(root: THREE.Object3D, template: LightTemplate, view: THREE.Quaternion): void {
  root.traverse((o) => {
    const lit = o.userData.lit as Lit | undefined;
    if (!lit) return;
    const { geometry } = o as THREE.Mesh;
    const color = geometry.getAttribute('color') as THREE.BufferAttribute;
    vertexColors(lit, template, view, color.array.subarray(...(cornersOf(geometry).map((i) => i * 3) as [number, number])) as Float32Array);
    color.needsUpdate = true;
  });
}

/** Where a geometry's corners begin and end in its attributes (or its index): the meshes of a chunk share theirs (chunks.ts). */
export function cornersOf({ index, attributes, drawRange: { start, count } }: THREE.BufferGeometry): [from: number, to: number] {
  return [start, Math.min((index ?? attributes.position!).count, start + count)];
}

export function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

export function singleMaterial(mesh: THREE.Mesh, what: string): THREE.Material {
  const sources = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (sources.length !== 1) throw new Error(`render: ${what} mesh ${mesh.name} uses multi-material groups`);
  return sources[0]!;
}
