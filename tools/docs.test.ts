/** The facts that people read first: what is in the repository, and which ROMs the game takes. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { HGSS_ROMS, SUPPORTED_ROMS } from '@opensinnoh/nds';

const ROOT = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const folders = (path: string) => readdirSync(join(ROOT, path), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const roms = Object.fromEntries(Object.entries({ ...SUPPORTED_ROMS, ...HGSS_ROMS }).filter(([, r]) => !r.preview));

it("README's layout names every package and pack", () => {
  const readme = read('README.md');
  expect([...readme.matchAll(/^\| `packages\/([\w-]+)` \|/gm)].map((m) => m[1]).sort()).toEqual(folders('packages'));
  const packs = /^\| `packs\/` \|(.*)$/m.exec(readme)![1]!;
  expect([...packs.matchAll(/`([\w-]+)`/g)].map((m) => m[1]).sort()).toEqual(folders('packs'));
});

it('README and the bug form list every ROM that players can use', () => {
  const table = [...read('README.md').matchAll(/^\| Pok.*`([0-9a-f]{40})`/gm)].map((m) => m[1]);
  expect(table.sort()).toEqual(Object.keys(roms).sort());
  const form = /id: rom\n[^]*?options:\n([^]*?)\n {4}\w/.exec(read('.github/ISSUE_TEMPLATE/bug_report.yml'))![1]!;
  expect(form.split('\n').map((l) => l.trim().slice(2)).filter((o) => !o.startsWith('None'))).toEqual([...new Set(Object.values(roms).map((r) => r.name))]);
});
