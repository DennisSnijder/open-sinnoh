import * as THREE from 'three';
import { dsVertexLight, type LightTemplate } from './lighting.ts';

/**
 * A lit mesh's world-space normals and light mask (POLYGON_ATTR bits 0–3), kept on `mesh.userData.lit`
 * so the area light's next template can relight it (`relight`). `own`: the material's own colours, which
 * replace the template's (a model drawn without the global material colours: props, indoor land, the field effect
 * models).
 *
 * Unlit polygons never follow the template's colours on the field: their vertex colour is a COLOR command's or the
 * diffuse DIF_AMB sets (bit 15), and the global diffuse would replace that only on outdoor land, whose unlit
 * materials all send COLOR commands.
 */
export interface Lit {
  mask: number;
  normals: Float32Array;
  own?: MaterialColors;
}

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
  const colours = litTemplate(template, lit);
  const worldToView = viewToWorld.clone().invert();
  const n = new THREE.Vector3();
  const rgb: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < lit.normals.length; i += 3) {
    n.fromArray(lit.normals, i).normalize().applyQuaternion(worldToView);
    dsVertexLight([n.x, n.y, n.z], lit.mask, colours, rgb);
    out.set(rgb, i);
  }
  return out;
}

/**
 * Lights a lit material's geometry (vertex colours) and drops its normals, returning them in world space
 * for a relight (null for an unlit material). `world` places normals in world space for geometry that
 * stays in model space (animated or moving objects); null = the geometry is already in world space.
 * `own`: light with the material's own colours instead of the template's.
 */
export function lightMesh(material: THREE.Material, geometry: THREE.BufferGeometry, world: THREE.Matrix4 | null, template: LightTemplate, view: THREE.Quaternion, own = false): Lit | null {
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
    if (own) {
      if (!ex.diffuse || !ex.ambient || !ex.specular || !ex.emission) throw new Error(`render: lit material ${material.name} has no material colours`);
      lit.own = { diffuse: ex.diffuse, ambient: ex.ambient, specular: ex.specular, emission: ex.emission };
    }
  }
  if (lit) geometry.setAttribute('color', new THREE.BufferAttribute(vertexColors(lit, template, view), 3));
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
