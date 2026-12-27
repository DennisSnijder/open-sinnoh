import { join } from 'node:path';
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

it("the simulation packages may not read the machine's clock or chance, nor the browser or Node", async () => {
  const eslint = new ESLint({ cwd: join(import.meta.dirname, '..') });
  const refused = async (pkg: string, code: string) => (await eslint.lintText(`export const x = ${code};\n`, { filePath: `packages/${pkg}/src/zz.ts` }))[0]!.messages.map((m) => m.ruleId);
  const bad = ['Math.random()', 'Date.now()', 'performance.now()', 'new Date()', 'crypto.getRandomValues(new Uint8Array(1))', 'localStorage.length', 'process.env.HOME', 'document.title'];
  for (const pkg of ['core', 'contracts', 'text', 'script', 'vm', 'world', 'battle', 'menus', 'game', 'services']) for (const code of bad) expect(await refused(pkg, code), `${pkg}: ${code}`).toHaveLength(1);
  expect(await refused('services', "new Date('2009-01-01')")).toEqual([]);
  expect(await refused('app', 'new Date()')).toEqual([]);
}, 60_000);
