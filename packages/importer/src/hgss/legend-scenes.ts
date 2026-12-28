import type { Model, StoryAssets } from '@opensinnoh/contracts';
import { asId, type Id } from '@opensinnoh/core';
import { decompressLz11, readNarc, type NitroFs } from '@opensinnoh/nds';
import { storyBackground, storyModel } from '../story-scene.ts';

/**
 * HeartGold's legends' scenes: the feathers' light (ov02 show_legendary_wing), the Clear Bell and the bird's landing on
 * Bell Tower (legend_cutscene_camera.c), both of demo/legend, and Ho-Oh's flight over Johto (overlay 106, a/2/4/3).
 */
const LEGEND = '/a/1/7/4';
const FLIGHT = '/a/2/4/3';

/** Scene model → the archive's model member and the animations it plays there (joints, pattern, texture and colour tracks). */
const FIELD: Record<string, [number, number[]]> = {
  'bell-rise': [18, [19, 20, 21]],
  bell: [18, [22, 23, 24]],
  'bell-shimmer': [25, [26, 27]],
  'bell-corner': [32, [33]],
  cry: [34, [35, 36, 37]],
  ...Object.fromEntries(
    (['rainbow', 'silver'] as const).flatMap((wing, w) =>
      (['begin', 'loop', 'end'] as const).map((part, p) => {
        const model = 55 + w * 10;
        return [`${wing}-${part}`, [model, [1, 2, 3].map((i) => model + p * 3 + i)]] as [string, [number, number[]]];
      }),
    ),
  ),
};
/** The flight's two parts, by the hour. */
const FLIGHT_MODELS: Record<string, [number, number[]]> = {
  'sky-day': [0, [1, 2, 3, 4]],
  'sky-dusk': [5, [6, 7, 8, 9]],
  'sky-night': [10, [11, 12, 13, 14]],
  'tower-day': [15, [16, 17, 18]],
  'tower-dusk': [19, [20, 21, 22]],
  'tower-night': [23, [24, 25, 26]],
};
/** The falling leaves: two planes of six pictures each, of one tile set whose colours go to palette 6. */
const LEAVES = { near: 41, far: 47, frames: 6, chars: 53, palette: 54, slot: 6 };

export function importLegendScenes(fs: NitroFs, ns: string, assets: Map<string, Uint8Array>): { tables: StoryAssets; models: Model[] } {
  const legend = readNarc(fs.file(LEGEND));
  const flight = readNarc(fs.file(FLIGHT)).map(decompressLz11);
  const out = { tables: { models: {}, backgrounds: {} } as StoryAssets, models: [] as Model[] };
  for (const [archive, models] of [[legend, FIELD], [flight, FLIGHT_MODELS]] as const)
    for (const [key, [member, tracks]] of Object.entries(models)) {
      const at = { dir: `scenes/legend/${key}`, id: asId(`${ns}:MODEL_LEGEND_${key.toUpperCase().replace('-', '_')}`), where: `legend scene ${key}` };
      const { record, scene } = storyModel(archive[member]!, tracks.map((i) => archive[i]!), at, assets);
      out.models.push(record);
      out.tables.models[key] = scene;
    }
  for (const plane of ['near', 'far'] as const)
    for (let i = 0; i < LEAVES.frames; i++) {
      const path = `scenes/legend/leaves-${plane}-${i}.png`;
      assets.set(path, storyBackground({ chars: legend[LEAVES.chars]!, palette: legend[LEAVES.palette]!, map: legend[LEAVES[plane] + i]! }, LEAVES.slot, 1));
      out.tables.backgrounds[`leaves-${plane}-${i}`] = asId(`${ns}:${path}`) satisfies Id;
    }
  return out;
}
