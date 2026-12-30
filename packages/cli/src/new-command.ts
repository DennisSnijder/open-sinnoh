/**
 * `opensinnoh new <mod-id> [--base platinum|fixture] [--output <dir>]`: a mod folder that runs as it is: its
 * manifest, one text, one person patched into a town of the base game with a TypeScript script, a tsconfig for
 * editor types and a README. Mods live in the checkout's git-ignored `mods/` by default (the project's own packs
 * are in `packs/`), or anywhere else (`--output`), with a link to the checkout's `@opensinnoh/script` (build-command.ts).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isPackId } from '@opensinnoh/core';
import { ENGINE_VERSION } from '@opensinnoh/game';
import { writeScripts } from './build-command.ts';
import { CHECKOUT, shown } from './workspace.ts';

/**
 * Where the person stands in each base game: a free, walkable tile near where a new game starts, facing the door. The
 * tile left of it is free too: `dev.json` starts the game there, facing the person.
 */
const BASES = {
  platinum: { zone: 'platinum:MAP_HEADER_TWINLEAF_TOWN', test: { path: '/sourceIndex', value: 411 }, where: 'Twinleaf Town, right of your house', sprite: 'platinum:OBJ_EVENT_GFX_YOUNGSTER', x: 119, z: 887 },
  fixture: { zone: 'fixture:TOWN', test: { path: '/name', value: 'Town' }, where: 'the town, beside the door you come out of', sprite: 'fixture:SPRITE_HELPER', x: 12, z: 15 },
} as const;

/** The local ids a mod's objects take (a zone's objects are 0–255; the base games' own are below 100). */
const MOD_LOCAL_IDS = { first: 100, last: 255 };

/** The local ids of `zone`'s objects in the pack folders under `dirs` (whole zone records and objects patched in). */
function usedLocalIds(zone: string, dirs: readonly string[]): Set<number> {
  const used = new Set<number>();
  const add = (objects: unknown) => {
    for (const o of Array.isArray(objects) ? objects : [objects]) if (typeof (o as { localId?: unknown } | null)?.localId === 'number') used.add((o as { localId: number }).localId);
  };
  const read = (file: string): unknown => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined);
  for (const dir of dirs) {
    const data = read(join(dir, 'data.json')) as { zones?: { id: string; events?: { objects?: unknown } }[] } | undefined;
    for (const z of data?.zones ?? []) if (z.id === zone) add(z.events?.objects ?? []);
    const patches = (read(join(dir, 'patches.json')) ?? []) as { registry: string; id: string; operations: { op: string; value?: unknown }[] }[];
    for (const p of patches) if (p.registry === 'zones' && p.id === zone) for (const op of p.operations) if (op.op === 'add' || op.op === 'replace') add(op.value);
  }
  return used;
}

/**
 * A local id for the mod's person no pack or mod in this checkout uses in the zone, starting from one its id picks, so
 * two mods made on different machines rarely take the same one (two packs that put one local id into a zone do not
 * load together).
 */
export function pickLocalId(id: string, used: ReadonlySet<number>): number {
  const span = MOD_LOCAL_IDS.last - MOD_LOCAL_IDS.first + 1;
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  for (let i = 0; i < span; i++) {
    const localId = MOD_LOCAL_IDS.first + ((hash + i) % span);
    if (!used.has(localId)) return localId;
  }
  throw new Error(`every local id from ${MOD_LOCAL_IDS.first} to ${MOD_LOCAL_IDS.last} is taken in that zone`);
}

/** The pack folders of this checkout: its own packs, the mods in mods/ and the player's import. */
const checkoutPacks = () =>
  [join(CHECKOUT, 'packs'), join(CHECKOUT, 'mods'), join(CHECKOUT, '.opensinnoh-cache')].flatMap((parent) => (existsSync(parent) ? readdirSync(parent).map((name) => join(parent, name)).filter((d) => existsSync(join(d, 'pack.json'))) : []));

/** The new mod's `dev.json` start (`workspace.ts` `readDevStart`): beside its person, facing them. */
export const devStartOf = (base: Base) => `${BASES[base].zone},${BASES[base].x - 1},${BASES[base].z},right`;
export type Base = keyof typeof BASES;
export const MOD_BASES = Object.keys(BASES) as Base[];

const title = (id: string) => id.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n';

/** The new mod's files by path. */
export function scaffold(id: string, base: Base, checkoutFromMod: string, localId: number, folder = `mods/${id}`): Map<string, string> {
  const b = BASES[base];
  const name = title(id);
  const greeter = `${id}:Greeter`;
  return new Map([
    ['pack.json', json({ id, name, author: 'Your name', description: 'What your mod adds, in a sentence.', version: '0.1.0', engine: `^${ENGINE_VERSION}`, base, dependencies: { [base]: '^0.1.0' }, loadAfter: [base] })],
    ['data.json', json({ texts: [{ id: `${id}:Text_Hello`, text: `Hello! I'm new around here.\nA mod brought me to this town.` }] })],
    [
      'patches.json',
      json([
        {
          registry: 'zones',
          id: b.zone,
          operations: [
            { op: 'test', ...b.test },
            { op: 'add', path: '/events/objects/-', value: { localId, sprite: b.sprite, movementType: 16, trainerType: 0, label: greeter, facing: 'left', data: [0, 0, 0], range: { x: 0, z: 0 }, x: b.x, z: b.z, y: 0 } },
          ],
        },
      ]),
    ],
    [
      'scripts/greeter.ts',
      `// The greeter's script: when the player talks to them, they turn, say their line and wait for a button.
// \`opensinnoh build\` compiles scripts/*.ts to scripts.ir, and \`opensinnoh dev\` does on every save.
import { label, text } from '@opensinnoh/script';

export default [
  label('${greeter}', (s) => {
    s.lockAll();
    s.facePlayer();
    s.message(text('${id}:Text_Hello'));
    s.waitButton();
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),
];
`,
    ],
    ['tsconfig.json', json({ extends: `${checkoutFromMod}/tsconfig.json`, compilerOptions: { types: [], paths: { '@opensinnoh/*': [`${checkoutFromMod}/packages/*/src/index.ts`] } }, include: ['scripts/**/*.ts', 'poketch/*.ts'] })],
    ['.gitignore', 'node_modules/\n'],
    ['dev.json', json({ at: devStartOf(base) })],
    [
      'README.md',
      `# ${name}

A mod for OpenSinnoh on \`${base}\`. It puts a person in ${b.where}, who says hello.

- \`pack.json\`: the mod's id, name, version and what it needs.
- \`data.json\`: its records (the line of text).
- \`patches.json\`: changes to the base game's records (the person, added to the town's objects).
- \`scripts/*.ts\`: its scripts in TypeScript, built to \`scripts.ir\`.
- \`dev.json\`: where \`opensinnoh dev\`'s link starts a new game (beside the person). Not part of the mod.

From the OpenSinnoh checkout:

\`\`\`sh
pnpm opensinnoh dev ${folder}      # play it: open the ${id} link it prints; edits show as you save
pnpm opensinnoh check ${folder}    # check its records and references
pnpm opensinnoh pack ${folder}     # a .zip to install in Options › Data
\`\`\`

The guide: docs/modding.md in the checkout.
`,
    ],
  ]);
}

export async function newMod(id: string, base: string, output?: string): Promise<{ dir: string; files: string[] }> {
  if (!isPackId(id)) throw new Error(`${id}: a mod id is lowercase letters, digits and dashes, starting with a letter (my-mod)`);
  if (!(MOD_BASES as string[]).includes(base)) throw new Error(`--base ${base}: one of ${MOD_BASES.join(', ')}`);
  const dir = resolve(output ?? join(CHECKOUT, 'mods', id));
  if (existsSync(dir)) throw new Error(`${shown(dir)} exists`);
  if (existsSync(join(CHECKOUT, 'packs', id))) throw new Error(`${id} is the id of a pack that comes with OpenSinnoh`);
  const files = scaffold(id, base as Base, relative(dir, CHECKOUT).split(sep).join('/'), pickLocalId(id, usedLocalIds(BASES[base as Base].zone, checkoutPacks())), relative(CHECKOUT, dir).split(sep).join('/'));
  for (const [path, text] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  await writeScripts(dir);
  return { dir, files: [...files.keys(), 'scripts.ir'].sort() };
}
