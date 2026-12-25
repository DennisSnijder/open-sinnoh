// Makes Aurora Isle: `pnpm tsx packs/aurora-isle/source/build.ts` writes the models, the pictures and data.json.
// Then `pnpm opensinnoh build packs/aurora-isle` compiles the scripts.
//
// Where to change what: the island's shape and cover are the two letter maps (isle.ground.txt, isle.cover.txt; the
// letters are listed in lib/ground.ts and isle.ts), the cave's the other two; what stands where is in isle.ts, how it
// looks in models.ts and textures.ts; people, light, weather, trainers and wild Pokémon are in records.ts, every line
// anyone says in texts.ts.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng } from './lib/png.ts';
import type { Image } from './lib/image.ts';
import { gltf, type Mesh } from './lib/mesh.ts';
import { bands, places } from './isle.ts';
import * as model from './models.ts';
import { M, records, scrolls } from './records.ts';
import { ATLAS, PICTURES, WEATHER } from './textures.ts';

const PACK = join(import.meta.dirname, '..');
for (const folder of ['models', 'weather']) {
  rmSync(join(PACK, folder), { recursive: true, force: true });
  mkdirSync(join(PACK, folder), { recursive: true });
}
const picture = (file: string, image: Image) => writeFileSync(join(PACK, file), encodePng(image.width, image.height, image.data));

const f = model.furniture;
/** The props, by name: what a chunk places (isle.ts). An array is a model of several parts. */
const PROPS: Record<string, Mesh | Mesh[]> = {
  'tree-tall': model.conifer(46, 13, 5, 1),
  'tree-wide': model.conifer(38, 14.5, 4, 2),
  'tree-small': model.conifer(24, 9, 3, 3),
  'rock-a': model.rock(19, 13, 4),
  'rock-b': model.rock(22, 17, 9),
  lantern: model.lantern(),
  house: model.house(true),
  door: model.door(),
  doorway: model.doorway(),
  tower: model.tower(),
  'tent-red': model.tent('canvasRed'),
  'tent-blue': model.tent('canvasBlue'),
  crates: model.crates(),
  campfire: model.campfire(),
  telescope: model.telescope(),
  boat: model.boat(),
  jetty: model.jetty(),
  snowman: model.snowman(),
  signpost: model.signpost(),
  'cave-mouth': model.caveMouth(),
  'ice-a': model.iceCluster(1),
  'ice-b': model.iceCluster(2),
  wreck: model.wreck(),
  stove: f.stove(true),
  shelf: f.shelf(),
  chest: f.chest(),
  petrel: f.model(),
  bed: f.bed(),
  table: f.table(),
  stool: f.stool(),
  'hook-lamp': f.lamp(),
  bands: bands(),
};
/** The things scripts put there and take away: model sprites of objects. */
const SPRITES: Record<string, Mesh> = { 'lantern-light': model.lanternLight(), 'tower-light': model.towerLight(), 'ice-wall': model.iceWall(), nameplate: model.nameplate(), whirl: model.whirl() };

const { chunks, matrices } = places();
const used = new Set<string>();
/** Each model's sliding materials (`textureAnimations`), by model name. */
const sliding: Record<string, string[]> = {};
const write = (name: string, meshes: Mesh[]) => {
  const { json, bin } = gltf(meshes, model.MATERIALS, `${name}.bin`);
  writeFileSync(join(PACK, 'models', `${name}.gltf`), JSON.stringify(json) + '\n');
  writeFileSync(join(PACK, 'models', `${name}.bin`), bin);
  const materials = [...new Set(meshes.flatMap((m) => [...m.parts.keys()]))];
  for (const m of materials) used.add(model.MATERIALS[m]!.texture);
  sliding[name] = materials.filter((m) => m in scrolls);
};
for (const [name, mesh] of Object.entries({ ...PROPS, ...SPRITES })) write(name, Array.isArray(mesh) ? mesh : [mesh]);
for (const [name, chunk] of Object.entries(chunks)) write(`land-${name.toLowerCase().replace('_', '-')}`, [chunk.model]);

picture('models/things.png', ATLAS.image);
for (const [name, image] of Object.entries(PICTURES)) if (used.has(`${name}.png`)) picture(`models/${name}.png`, image);
for (const [name, image] of Object.entries(WEATHER)) picture(`weather/${name}.png`, image);

const data = records({ props: Object.keys(PROPS), sprites: Object.keys(SPRITES), chunks, matrices, sliding });
// One record a line: short to read, small to ship.
const text = Object.entries(data).map(([registry, list]) => `  ${JSON.stringify(registry)}: [\n${list.map((r) => `    ${JSON.stringify(r)}`).join(',\n')}\n  ]`);
writeFileSync(join(PACK, 'data.json'), `{\n${text.join(',\n')}\n}\n`);
process.stdout.write(`${M}: ${Object.values(data).reduce((n, l) => n + l.length, 0)} records\n`);
