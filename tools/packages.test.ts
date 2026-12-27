/** The packages' layering: what a package imports it declares, by name and not by another's files, and never in a circle. Tests and their helpers may reach anywhere. */
import { readdirSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const TESTS = /(\.test|testing|fixture|rom-battle)\.ts$/;
const packages = readdirSync(join(ROOT, 'packages')).map((name) => {
  const { dependencies = {} } = JSON.parse(readFileSync(join(ROOT, 'packages', name, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
  const files = readdirSync(join(ROOT, 'packages', name, 'src'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !TESTS.test(f));
  const imports = files.flatMap((f) => [...readFileSync(join(ROOT, 'packages', name, 'src', f), 'utf8').matchAll(/(?:from|import\() ?'([^']+)'/g)].map((m) => ({ file: `packages/${name}/src/${f}`, of: m[1]! })));
  return { name, dependencies, uses: Object.keys(dependencies).filter((d) => d.startsWith('@opensinnoh/')).map((d) => d.slice(12)), imports };
});

it('a package declares the packages it imports', () => {
  const undeclared = packages.flatMap((p) => p.imports.filter(({ of }) => of.startsWith('@opensinnoh/') && ![p.name, ...p.uses].includes(of.split('/')[1]!)));
  expect(undeclared).toEqual([]);
});

/** The command line tool runs from the checkout only, with the repository's own tools. */
const FROM_ROOT = ['cli'];
it('a package declares the libraries it imports', () => {
  const { devDependencies } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> };
  const library = (of: string) => of.split('/').slice(0, of.startsWith('@') ? 2 : 1).join('/');
  const undeclared = packages.flatMap((p) => {
    const declared = { ...(FROM_ROOT.includes(p.name) ? devDependencies : {}), ...p.dependencies };
    return p.imports.filter(({ of }) => /^[@a-z]/.test(of) && !/^(@opensinnoh\/|node:)/.test(of) && !(library(of) in declared));
  });
  expect(undeclared).toEqual([]);
});

it('no package imports another’s files', () => {
  const reaches = packages.flatMap((p) => p.imports.filter(({ file, of }) => {
    const target = of.startsWith('.') ? normalize(join(file, '..', of)) : '';
    return target.startsWith('packages/') && !target.startsWith(`packages/${p.name}/`);
  }));
  expect(reaches).toEqual([]);
});

it('no package depends on itself through others', () => {
  const uses = new Map(packages.map((p) => [p.name, p.uses]));
  const below = (name: string, seen = new Set<string>()): Set<string> => {
    for (const d of uses.get(name)!) if (!seen.has(d)) below(d, seen.add(d));
    return seen;
  };
  expect(packages.map((p) => p.name).filter((name) => below(name).has(name))).toEqual([]);
});
