import * as THREE from 'three';
import { dsVertexLight, type LightTemplate } from './lighting.ts';

/**
 * A lit mesh's world-space normals and light mask (POLYGON_ATTR bits 0–3), kept on `mesh.userData.lit`
 * so the area light's next template can relight it (`relight`). `own`: the material's own colours, which
 * replace the template's (`MaterialSource`). Mask 0 is an unlit polygon in the template's diffuse (`stamped`).
 */
export interface Lit {
  mask: number;
  normals: Float32Array;
  own?: MaterialColors;
}

/**
 * Whose material colours light a model:
 * - `own`: its materials' (indoor land and props, the Simple3D models: signposts, field effects, gym pieces);
 * - `global`: the template's, by NNS_G3dMdlUseGlb* (outdoor land, billboards). Unlit polygons keep their vertex
 *   colour: a COLOR command's, as every unlit material of the outdoor land sends;
 * - `stamped`: the template's, written into every material (outdoor props: MapPropManager_Render,
 *   ModelAttributes_ApplyToModel). An unlit polygon whose vertex colour is its material's diffuse (DIF_AMB bit 15,
 *   no COLOR command) takes the template's diffuse too.
 */
export type MaterialSource = 'own' | 'global' | 'stamped';

type MaterialColors = Pick<LightTemplate, 'diffuse' | 'ambient' | 'specular' | 'emission'>;

/** The template's lights with the lit mesh's material colours. */
function litTemplate(template: LightTemplate, lit: Lit): LightTemplate {
  return lit.own ? { ...template, ...lit.own } : template;
}

/**
 * DS lighting: vertex colours for a `Lit` mesh under an area light template, whose light vectors are in view space.
 * Replaces any colours (the DS NORMAL command does too).
 */
function vertexColors(lit: Lit, template: LightTemplate, viewToWorld: THREE.Quaternion, out: Float32Array<ArrayBufferLike> = new Float32Array(lit.normals.length)): Float32Array<ArrayBufferLike> {
  if (lit.mask === 0) {
    for (let i = 0; i < out.length; i += 3) out.set(template.diffuse, i);
    return out;
  }
  const colours = litTemplate(template, lit);
  const worldToView = viewToWorld.clone().invert();
  const n = new THREE.Vector3();
  const rgb: [number, number, number] = [0, 0, 0];
  const from = lit.normals;
  for (let i = 0; i < from.length; i += 3) {
    // A face's vertices mostly share a normal, and so a colour.
    if (i === 0 || from[i] !== from[i - 3] || from[i + 1] !== from[i - 2] || from[i + 2] !== from[i - 1]) {
      n.fromArray(from, i).normalize().applyQuaternion(worldToView);
      dsVertexLight([n.x, n.y, n.z], lit.mask, colours, rgb);
    }
    out[i] = rgb[0];
    out[i + 1] = rgb[1];
    out[i + 2] = rgb[2];
  }
  return out;
}

/**
 * Lights a lit material's geometry (vertex colours) and drops its normals, returning them in world space
 * for a relight (null for an unlit material). `world` places normals in world space for geometry that
 * stays in model space (animated or moving objects); null = the geometry is already in world space.
 */
export function lightMesh(material: THREE.Material, geometry: THREE.BufferGeometry, world: THREE.Matrix4 | null, template: LightTemplate, view: THREE.Quaternion, source: MaterialSource): Lit | null {
  const ex = (material.userData.lantern ?? {}) as { lit?: boolean; lights?: number } & Partial<MaterialColors>;
  let lit: Lit | null = null;
  if (ex.lit && geometry.attributes.normal) {
    let normals: Float32Array;
    if (!world) normals = Float32Array.from(geometry.attributes.normal.array);
    else {
      const probe = geometry.clone().applyMatrix4(world);
      normals = Float32Array.from(probe.attributes.normal!.array);
      probe.dispose();
    }
    lit = { mask: ex.lights ?? 0, normals };
    if (source === 'own') {
      if (!ex.diffuse || !ex.ambient || !ex.specular || !ex.emission) throw new Error(`render: lit material ${material.name} has no material colours`);
      lit.own = { diffuse: ex.diffuse, ambient: ex.ambient, specular: ex.specular, emission: ex.emission };
    }
  } else if (source === 'stamped' && !ex.lit && ex.diffuse && colouredAs(geometry, ex.diffuse)) {
    lit = { mask: 0, normals: new Float32Array(geometry.attributes.position!.count * 3) };
  }
  if (lit) geometry.setAttribute('color', new THREE.BufferAttribute(vertexColors(lit, template, view), 3));
  geometry.deleteAttribute('normal');
  return lit;
}

/** Every vertex has this colour. In the ROMs' outdoor props that is a polygon that sends no COLOR command. */
function colouredAs(geometry: THREE.BufferGeometry, rgb: LightTemplate['diffuse']): boolean {
  const color = geometry.attributes.color;
  if (!color) return false;
  for (let i = 0; i < color.count; i++) for (let k = 0; k < 3; k++) if (Math.abs(color.getComponent(i, k) - rgb[k]!) > 1 / 255) return false;
  return true;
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
    const color = (o as THREE.Mesh).geometry.getAttribute('color') as THREE.BufferAttribute;
    vertexColors(lit, template, view, color.array as Float32Array);
    color.needsUpdate = true;
  });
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
