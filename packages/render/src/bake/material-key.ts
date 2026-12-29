import type { AssetRef, TextureAnimation } from '@opensinnoh/contracts';
import type { GlowKind } from '../enhanced/light-sources.ts';
import { waterOf } from '../water-kind.ts';
import type { MaterialColors } from './vertex-light.ts';

/**
 * DS material state carried in glTF `materials[].extras.lantern` (contracts records.ts, Model). Every field
 * is optional, so a glTF from Blender without extras renders as a plain model: alpha 31 (opaque), cull from
 * the glTF material side (doubleSided → none, else back), lit false (no DS vertex lighting, colours as
 * exported), the texture from the glTF image, fog false, polygon ID 0 (read by the composite pass:
 * DS fog and edge marking).
 */
export interface OpenSinnohExtras extends Partial<MaterialColors> {
  alpha?: number;
  cull?: 'back' | 'front' | 'none';
  fog?: boolean;
  lit?: boolean;
  lights?: number;
  polygonId?: number;
  depthUpdate?: boolean;
  texture?: string;
  palette?: string;
  glow?: GlowKind;
}

/** What a texture animation applies to. */
export type AnimationTarget = Pick<TextureAnimation, 'id' | 'kind'> & { texture?: string; material?: string; frames?: number | readonly { texture: string }[] };
/** Where a material's textures bind by name: the loaded area's set, and that of the chunk's own zone's area. */
export interface Sets {
  set?: AssetRef;
  own?: AssetRef;
}

/** The animation of a material's texture: its model's own, else one that applies to every model. */
export function textureAnimation<A extends AnimationTarget>(material: string, texture: string, ofModel: readonly A[], ofAll: readonly A[]): Exclude<A, { kind: 'alpha' }> | undefined {
  const matches = (a: A): a is Exclude<A, { kind: 'alpha' }> => (a.kind === 'frames' ? a.texture === texture : a.kind === 'scroll' && a.material === material);
  return ofModel.find(matches) ?? ofAll.find(matches);
}
export const fadeOf = <A extends AnimationTarget>(material: string, ofModel: readonly A[]): Extract<A, { kind: 'alpha' }> | undefined => ofModel.find((a): a is Extract<A, { kind: 'alpha' }> => a.kind === 'alpha' && a.material === material);

/** Which converted material (materials.ts `Materials`) a glTF material becomes: one for all that look the same. `map`: its own texture's id. */
export function materialKey(name: string, ex: OpenSinnohExtras, map: string | undefined, color: string, { set, own }: Sets, vertexColors: boolean, anim?: AnimationTarget, fade?: AnimationTarget): string {
  return [map ?? `${set}/${own === set ? '' : (own ?? '')}/${ex.texture}__${ex.palette}`, color, ex.alpha ?? 31, ex.cull ?? 'back', ex.lit ?? false, vertexColors, ex.fog ?? false, ex.polygonId ?? 0, anim?.id ?? '', fade?.id ?? '', waterOf(name)].join('|');
}

/**
 * The texture a material binds by name (`<texture>__<palette>`), from which set and under which name; null where neither
 * lists it: the DS leaves it unbound, so its polygons draw untextured. The DS binds textures and palettes apart, so a texture the
 * set lists under other palettes only still shows: in the first of those here (`other`; a corner in Iron Island's B2F asks for a
 * palette its set does not have, and stood there white).
 */
export function boundTexture(name: string, texture: string, set: AssetRef, listed: ReadonlySet<string>, own?: AssetRef, ownListed?: ReadonlySet<string>): { from: AssetRef; name: string; other?: true } | null {
  if (listed.has(name)) return { from: set, name };
  if (own && ownListed?.has(name)) return { from: own, name };
  for (const n of listed) if (n.startsWith(`${texture}__`)) return { from: set, name: n, other: true };
  return null;
}
