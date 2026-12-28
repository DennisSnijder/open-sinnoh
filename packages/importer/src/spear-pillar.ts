import type { Model, SpearPillarAssets } from '@opensinnoh/contracts';
import { asId, type Id } from '@opensinnoh/core';
import { readNarc, type NitroFs } from '@opensinnoh/nds';
import { storyBackground, storyModel } from './story-scene.ts';

/** Archive member identities from the scene research, never asset bytes from the reference project. */
const INVENTORY: [number, number[]][] = [
  [6, [4, 5]],
  [12, [11]],
  [8, [7]],
  [10, [9]],
  [46, []],
  [24, [22, 23]],
  [79, [77, 78, 80, 81]],
  [84, [82, 83]],
  [65, []],
  [66, [67]],
  [68, [69]],
  [61, [62]],
  [63, [64]],
  [13, [14]],
  [60, []],
  [59, [57, 58]],
  [45, [43, 44]],
  [17, [15, 16]],
  [53, [51, 52]],
  [55, [54, 56]],
  [26, [25, 27]],
  [29, [28, 30]],
  [32, [31, 33]],
  [35, [34, 36]],
  [38, [37, 39]],
  [41, [40]],
  [42, []],
];

export function importSpearPillar(
  fs: NitroFs,
  assets: Map<string, Uint8Array>,
  messages: Id[],
): { tables: SpearPillarAssets; models: Model[] } {
  const archive = readNarc(fs.file('/arc/demo_tengan_gra.narc'));
  const records: Model[] = [];
  const models: SpearPillarAssets['models'] = {};
  for (const [member, tracks] of INVENTORY) {
    const at = { dir: `scenes/tengan/${member}`, id: asId(`platinum:MODEL_TENGAN_${member}`), where: `Tengan ${member}` };
    const { record, scene } = storyModel(archive[member]!, tracks.map((i) => archive[i]!), at, assets);
    records.push(record);
    models[member] = scene;
  }
  const backgrounds: Record<string, Id> = {};
  for (const [name, chars, palette, map] of [
    ['chain', 74, 75, 76],
    ['guardians', 70, 71, 72],
    ['giratina', 18, 19, 20],
  ] as const) {
    const path = `scenes/tengan/${name}.png`;
    assets.set(path, storyBackground({ chars: archive[chars]!, palette: archive[palette]!, map: archive[map]! }));
    backgrounds[name] = asId(`platinum:${path}`);
  }
  return { tables: { models, backgrounds, messages }, models: records };
}
