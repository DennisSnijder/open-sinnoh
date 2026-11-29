/**
 * `opensinnoh new <mod-id> [--base platinum|fixture] [--output <dir>]`: a mod folder that runs as it is: its
 * manifest, one text, one person patched into a town of the base game with a TypeScript script, a tsconfig for
 * editor types and a README. Mods live in the checkout's git-ignored `mods/` by default (the project's own packs
 * are in `packs/`); a mod's scripts import `@opensinnoh/script` from the checkout, so its folder must be inside it.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isPackId } from '@opensinnoh/core';
import { writeScripts } from './build-command.ts';
import { CHECKOUT } from './workspace.ts';

/**
 * Where the person stands in each base game: a free, walkable tile near where a new game starts, facing the door. The
 * tile left of it is free too: `dev.json` starts the game there, facing the person.
 */
const BASES = {
  platinum: { zone: 'platinum:MAP_HEADER_TWINLEAF_TOWN', test: 'Twinleaf Town', where: 'Twinleaf Town, right of your house', sprite: 'platinum:OBJ_EVENT_GFX_YOUNGSTER', localId: 100, x: 119, z: 887 },
  fixture: { zone: 'fixture:TOWN', test: 'Town', where: 'the town, beside the door you come out of', sprite: 'fixture:SPRITE_HELPER', localId: 101, x: 12, z: 15 },
} as const;

/** The new mod's `dev.json` start (`workspace.ts` `readDevStart`): beside its person, facing them. */
export const devStartOf = (base: Base) => `${BASES[base].zone},${BASES[base].x - 1},${BASES[base].z},right`;
export type Base = keyof typeof BASES;
export const MOD_BASES = Object.keys(BASES) as Base[];

const title = (id: string) => id.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n';

/** The new mod's files by path. */
export function scaffold(id: string, base: Base, checkoutFromMod: string): Map<string, string> {
  const b = BASES[base];
  const name = title(id);
  const greeter = `${id}:Greeter`;
  return new Map([
    ['pack.json', json({ id, name, author: 'Your name', description: 'What your mod adds, in a sentence.', version: '0.1.0', engine: '^1.0.0', base, dependencies: { [base]: '^0.1.0' }, loadAfter: [base] })],
    ['data.json', json({ texts: [{ id: `${id}:Text_Hello`, text: `Hello! I'm new around here.\nA mod brought me to this town.` }] })],
    [
      'patches.json',
      json([
        {
          registry: 'zones',
          id: b.zone,
          operations: [
            { op: 'test', path: '/name', value: b.test },
            { op: 'add', path: '/events/objects/-', value: { localId: b.localId, sprite: b.sprite, movementType: 16, trainerType: 0, label: greeter, facing: 'left', data: [0, 0, 0], range: { x: 0, z: 0 }, x: b.x, z: b.z, y: 0 } },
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
    ['tsconfig.json', json({ extends: `${checkoutFromMod}/tsconfig.json`, include: ['scripts/**/*.ts', 'poketch/*.ts'] })],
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
pnpm opensinnoh dev mods/${id}      # play it: open the ${id} link it prints; edits show as you save
pnpm opensinnoh check mods/${id}    # check its records and references
pnpm opensinnoh pack mods/${id}     # a .zip to install in Options › DATA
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
  if (!dir.startsWith(CHECKOUT + sep)) throw new Error(`${dir}: a mod folder must be inside the OpenSinnoh checkout (${CHECKOUT}), where its scripts find @opensinnoh/script`);
  if (existsSync(dir)) throw new Error(`${relative(process.cwd(), dir) || dir} exists`);
  if (existsSync(join(CHECKOUT, 'packs', id))) throw new Error(`${id} is the id of a pack that comes with OpenSinnoh`);
  const files = scaffold(id, base as Base, relative(dir, CHECKOUT).split(sep).join('/'));
  for (const [path, text] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  await writeScripts(dir);
  return { dir, files: [...files.keys(), 'scripts.ir'].sort() };
}
