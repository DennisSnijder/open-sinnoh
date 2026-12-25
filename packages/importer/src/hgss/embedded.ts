/**
 * HeartGold's models that carry their own textures: the objects drawn as models instead of billboards (overlay 1
 * ov01_02208E30, NARC 103: the Rocket hideout's doors, the souvenir shop's shelf), and the hideout's floor traps
 * (overlay 2 ov02_022460AC, NARC 174: Voltorb, Koffing or Geodude bursts out of the floor under the player).
 */
import type { FieldEffect, Model, TextureAnimation } from '@opensinnoh/contracts';
import { asId, type Id } from '@opensinnoh/core';
import { modelToGltf, readColorAnimations, readJointAnimations, readModels, readTex0 } from '@opensinnoh/g3d';

const enc = new TextEncoder();

/** One model with its textures and its joint clips, as `models/<path>/model.gltf`. */
export function embeddedModel(bytes: Uint8Array, where: string, id: Id, path: string, clips: { clip: string; animation: ReturnType<typeof readJointAnimations>[number] }[], assets: Map<string, Uint8Array>, warn: (w: string) => void): Model {
  const [model, ...more] = readModels(bytes);
  const embed = readTex0(bytes);
  if (!model || more.length || !embed) throw new Error(`${where}: expected one model with its textures`);
  const res = modelToGltf(model, { embed, animations: clips });
  res.warnings.forEach(warn);
  const dir = `models/${path}`;
  for (const [file, png] of res.images) assets.set(`${dir}/${file}`, png);
  assets.set(`${dir}/model.gltf`, enc.encode(JSON.stringify(res.gltf)));
  return { id, gltf: asId(`${id.slice(0, id.indexOf(':'))}:${dir}/model.gltf`) };
}

/** The traps by ScrCmd_708's number: each its model, joint animation and, where its smoke fades, colour animation. */
const TRAPS = [
  { name: 'SHOCK', model: 10, joint: 11 },
  { name: 'GAS', model: 3, joint: 4, colour: 5 },
  { name: 'ROCK', model: 6, joint: 7, colour: 8 },
] as const;

export function importFloorTraps(members: readonly Uint8Array[], ns: string, assets: Map<string, Uint8Array>, warn: (w: string) => void): { fieldEffects: FieldEffect[]; models: Model[]; textureAnimations: TextureAnimation[] } {
  const out = { fieldEffects: [] as FieldEffect[], models: [] as Model[], textureAnimations: [] as TextureAnimation[] };
  for (const t of TRAPS) {
    const where = `floor trap ${t.name}`;
    const [animation, ...more] = readJointAnimations(members[t.joint]!);
    if (!animation || more.length) throw new Error(`${where}: expected one joint animation`);
    const model = embeddedModel(members[t.model]!, where, asId(`${ns}:MODEL_FLOOR_TRAP_${t.name}`), `floor-trap/${t.name.toLowerCase()}`, [{ clip: 'trap', animation }], assets, warn);
    if ('colour' in t) {
      const alphas = readColorAnimations(members[t.colour]!).flatMap((a) => a.materials.map(({ material, alpha }): TextureAnimation => ({
        id: asId(`${ns}:TEXANIM_FLOOR_TRAP_${t.name}_${material}`),
        kind: 'alpha',
        material,
        alpha: typeof alpha === 'number' ? Array.from({ length: a.frames }, () => alpha) : alpha,
      })));
      model.animations = alphas.map((a) => a.id);
      out.textureAnimations.push(...alphas);
    }
    out.models.push(model);
    const name = `FLOOR_TRAP_${t.name}`;
    out.fieldEffects.push({ id: asId(`${ns}:FIELD_EFFECT_${name}`), name, model: model.id, animations: { trap: { clip: 'trap', ticks: animation.frames } } });
  }
  return out;
}
