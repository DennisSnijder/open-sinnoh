import type { Model, ShipScene } from '@opensinnoh/contracts';
import { asId, type Id } from '@opensinnoh/core';
import {
  decodeTexture,
  encodePng,
  findPalette,
  findTexture,
  modelToGltf,
  readColorAnimations,
  readJointAnimations,
  readModels,
  readPatternAnimations,
  readSrtAnimations,
  readTex0,
  readVisibilityAnimations,
} from '@opensinnoh/g3d';
import { animationFrames } from './gyms/index.ts';
import { PaletteRam, readNcgr, readNclr, readNscr, renderScreen } from './ui2d/nitro2d.ts';

/** The views carry their own camera. */
const camera: ShipScene['camera'] = { position: [0, 0, 1], target: [0, 0, 0], fovY: 30, near: 1, far: 2048 };

/** Where a scene's files and records go, and how a warning names it. */
export interface StoryPlace {
  dir: string;
  id: Id;
  where: string;
}

/** A story scene's model (`StoryAssets.models`) with the animation files it plays, each read by its own magic. */
export function storyModel(bytes: Uint8Array, tracks: readonly Uint8Array[], at: StoryPlace, assets: Map<string, Uint8Array>): { record: Model; scene: ShipScene } {
  const ns = at.id.slice(0, at.id.indexOf(':'));
  const of = <T>(magic: string, read: (b: Uint8Array) => T[]): T[] => tracks.flatMap((b) => (String.fromCharCode(...b.subarray(0, 4)) === magic ? read(b) : []));
  const [model, ...more] = readModels(bytes);
  const tex = readTex0(bytes);
  if (!model || more.length || !tex) throw new Error(`${at.where}: expected one textured model`);
  const joint = of('BCA0', readJointAnimations);
  if (joint.length > 1) throw new Error(`${at.where}: multiple joint tracks`);
  const srt = of('BTA0', readSrtAnimations);
  const colors = of('BMA0', readColorAnimations);
  for (const m of model.materials)
    if (m.projectionMap || srt.some((a) => a.materials.some((t) => t.material === m.name))) {
      m.flag &= ~1;
      m.texParam &= 0x3fffffff;
    }
  const converted = modelToGltf(model, {
    textureMatrices: true,
    localJointVertices: true,
    embed: tex,
    animations: joint.map((animation) => ({ clip: animation.name, animation })),
  });
  if (converted.warnings.length) throw new Error(`${at.where}: ${converted.warnings.join('; ')}`);
  assets.set(`${at.dir}/model.gltf`, new TextEncoder().encode(JSON.stringify(converted.gltf)));
  for (const [path, image] of converted.images) assets.set(`${at.dir}/${path}`, image);
  const patterns = of('BTP0', readPatternAnimations).map((a) => ({
    frames: a.frames,
    materials: a.materials.map((m) => ({
      material: m.material,
      keys: m.keys.map((k) => {
        const path = `${at.dir}/${k.texture}__${k.palette}.png`;
        const t = findTexture(tex, k.texture);
        if (!assets.has(path)) assets.set(path, encodePng(t.width, t.height, decodeTexture(tex, t, findPalette(tex, k.palette))));
        return { frame: k.frame, image: asId(`${ns}:${path}`) };
      }),
    })),
  }));
  const [visibility] = of('BVA0', readVisibilityAnimations);
  return {
    record: { id: at.id, gltf: asId(`${ns}:${at.dir}/model.gltf`) },
    scene: {
      model: at.id,
      clip: joint[0]?.name ?? '',
      frames: Math.max(1, ...tracks.map(animationFrames)),
      camera,
      srt,
      colors,
      patterns,
      ...(visibility ? { visibility: visibility.visible } : {}),
    },
  };
}

/** A story scene's 2D background: a screen of `chars`, with `palette` whole, or its first `palettes` loaded from palette `slot` on. */
export function storyBackground(files: { chars: Uint8Array; palette: Uint8Array; map: Uint8Array }, slot = 0, palettes = 0): Uint8Array {
  const screen = readNscr(files.map);
  const ram = new PaletteRam();
  ram.load(readNclr(files.palette), slot * 32, palettes * 32);
  return encodePng(screen.width, screen.height, renderScreen(screen, readNcgr(files.chars), ram));
}
