import { dsVertexLight, type LightTemplate } from '../lighting.ts';
import { floats, meant, moveNormals, type Geometry, type Mat4 } from './geometry.ts';
import type { OpenSinnohExtras } from './material-key.ts';

/**
 * A lit mesh's world-space normals and light mask (POLYGON_ATTR bits 0–3), kept on `mesh.userData.lit`
 * so the area light's next template can relight it (lit.ts `relight`). `own`: the material's own colours, which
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

export type MaterialColors = Pick<LightTemplate, 'diffuse' | 'ambient' | 'specular' | 'emission'>;

/** A turn from view space to world space (THREE.Quaternion has these). */
export interface Turn {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

/**
 * DS lighting: vertex colours for a `Lit` mesh under an area light template, whose light vectors are in view space.
 * Replaces any colours (the DS NORMAL command does too).
 */
export function vertexColors(lit: Lit, template: LightTemplate, viewToWorld: Turn, out: Float32Array = new Float32Array(lit.normals.length)): Float32Array {
  if (lit.mask === 0) {
    for (let i = 0; i < out.length; i += 3) out.set(template.diffuse, i);
    return out;
  }
  const colours = lit.own ? { ...template, ...lit.own } : template;
  // World to view: the turn back.
  const qx = -viewToWorld.x, qy = -viewToWorld.y, qz = -viewToWorld.z, qw = viewToWorld.w;
  const n: [number, number, number] = [0, 0, 0];
  const rgb: [number, number, number] = [0, 0, 0];
  const from = lit.normals;
  for (let i = 0; i < from.length; i += 3) {
    // A face's vertices mostly share a normal, and so a colour.
    if (i === 0 || from[i] !== from[i - 3] || from[i + 1] !== from[i - 2] || from[i + 2] !== from[i - 1]) {
      const scale = 1 / (Math.sqrt(from[i]! * from[i]! + from[i + 1]! * from[i + 1]! + from[i + 2]! * from[i + 2]!) || 1);
      const x = from[i]! * scale, y = from[i + 1]! * scale, z = from[i + 2]! * scale;
      const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
      n[0] = x + qw * tx + qy * tz - qz * ty;
      n[1] = y + qw * ty + qz * tx - qx * tz;
      n[2] = z + qw * tz + qx * ty - qy * tx;
      dsVertexLight(n, lit.mask, colours, rgb);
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
export function lightGeometry(material: string, ex: OpenSinnohExtras, geometry: Geometry, world: Mat4 | null, template: LightTemplate, view: Turn, source: MaterialSource): Lit | null {
  let lit: Lit | null = null;
  if (ex.lit && geometry.normal) {
    const from = geometry.normal.array;
    lit = { mask: ex.lights ?? 0, normals: world ? moveNormals(from, world) : Float32Array.from(from) };
    if (source === 'own') {
      if (!ex.diffuse || !ex.ambient || !ex.specular || !ex.emission) throw new Error(`render: lit material ${material} has no material colours`);
      lit.own = { diffuse: ex.diffuse, ambient: ex.ambient, specular: ex.specular, emission: ex.emission };
    }
  } else if (source === 'stamped' && !ex.lit && ex.diffuse && colouredAs(geometry, ex.diffuse)) {
    lit = { mask: 0, normals: new Float32Array(geometry.position!.array.length) };
  }
  if (lit) geometry.color = floats(vertexColors(lit, template, view), 3);
  delete geometry.normal;
  return lit;
}

/** Every vertex has this colour. In the ROMs' outdoor props that is a polygon that sends no COLOR command. */
function colouredAs({ color }: Geometry, rgb: LightTemplate['diffuse']): boolean {
  if (!color) return false;
  const at = meant(color);
  for (let i = 0; i < color.array.length; i += color.itemSize) for (let k = 0; k < 3; k++) if (Math.abs(at(i + k) - rgb[k]!) > 1 / 255) return false;
  return true;
}
