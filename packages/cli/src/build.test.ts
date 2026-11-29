import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseIR } from '@opensinnoh/core';
import { compileScripts, GENERATED_HEADER, writeScripts } from './build-command.ts';
import { main } from './index.ts';
import { openSinnohPacksPlugin } from './plugin.ts';

const ROOT = join(import.meta.dirname, '../../..');
const SCRIPT = pathToFileURL(join(ROOT, 'packages/script/src/index.ts')).href;

/** A pack folder outside the repo whose scripts import the builder by path. */
function tempPack(scripts: Record<string, string>): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'opensinnoh-build-')), 'mod');
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'pack.json'), JSON.stringify({ id: 'mod', name: 'Mod', version: '0.1.0', engine: '^1.0.0', dependencies: {}, loadAfter: [] }));
  for (const [name, src] of Object.entries(scripts)) writeFileSync(join(dir, 'scripts', name), src.replaceAll('@opensinnoh/script', SCRIPT));
  return dir;
}

const B = `import { label, text } from '@opensinnoh/script';
export default [label('mod:B', (s) => { s.message(text('mod:Text_B')); s.end(); })];
`;
const A = `import { label } from '@opensinnoh/script';
export default [label('mod:A', (s) => s.goTo(label('mod:B')))];
`;

describe('opensinnoh build', () => {
  it('the fixture pack written in TypeScript compiles to the fixture scripts.ir', async () => {
    const ir = await compileScripts(join(ROOT, 'packages/script/test/fixture'));
    expect(ir).toEqual(parseIR(readFileSync(join(ROOT, 'packs/fixture/scripts.ir'), 'utf8')));
  });

  it('writes scripts.ir with a header, files in name order, the same bytes every time', async () => {
    const dir = tempPack({ 'b.ts': B, 'a.ts': A });
    expect(await main(['build', dir])).toBe(0);
    const first = readFileSync(join(dir, 'scripts.ir'), 'utf8');
    expect(first).toBe(`${GENERATED_HEADER}mod:A::\n  go_to label(mod:B)\n\nmod:B::\n  message text(mod:Text_B)\n  end\n`);
    await writeScripts(dir);
    expect(readFileSync(join(dir, 'scripts.ir'), 'utf8')).toBe(first);
  });

  it('fails loudly: a hand-written scripts.ir, a file without labels, a bad script', async () => {
    const dir = tempPack({ 'a.ts': A });
    writeFileSync(join(dir, 'scripts.ir'), 'mod:A::\n  end\n');
    await expect(writeScripts(dir)).rejects.toThrow('scripts.ir was not written by opensinnoh build');
    await expect(compileScripts(tempPack({ 'a.ts': 'export const x = 1;\n' }))).rejects.toThrow('scripts/a.ts: needs `export default [label(...), ...]`');
    const bad = `import { label } from '@opensinnoh/script';\nexport default [label('mod:A', (s) => s.lockAll())];\n`;
    await expect(compileScripts(tempPack({ 'a.ts': bad }))).rejects.toThrow('scripts/a.ts: mod:A runs past its last command');
    await expect(compileScripts(tempPack({ 'a.ts': A, 'b.ts': A }))).rejects.toThrow('label mod:A is defined twice');
  });

  it('the dev server rebuilds scripts.ir when a script changes, and logs a broken one', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'opensinnoh-build-')), 'fixture');
    cpSync(join(ROOT, 'packs/fixture'), dir, { recursive: true });
    rmSync(join(dir, 'scripts.ir'));
    mkdirSync(join(dir, 'scripts'));
    const file = join(dir, 'scripts/a.ts');
    writeFileSync(file, A.replaceAll('mod:', 'fixture:').replaceAll('@opensinnoh/script', SCRIPT));
    let onChange: (file: string) => Promise<void> | void = () => {};
    const logs: string[] = [];
    const server = {
      watcher: { add() {}, on: (_: string, fn: typeof onChange) => void (onChange = fn) },
      ws: { send: (e: { event: string; data: { pack: string } }) => logs.push(`${e.event} ${e.data.pack}`) },
      middlewares: { use() {} },
      moduleGraph: { invalidateAll() {} },
      ssrLoadModule: (f: string) => import(`${pathToFileURL(f).href}?v=${logs.length}`),
      config: { logger: { info: (m: string) => logs.push(m), error: (m: string) => logs.push(m) } },
    };
    (openSinnohPacksPlugin([dir]).configureServer as unknown as (s: typeof server) => void)(server);
    await onChange(file);
    expect(readFileSync(join(dir, 'scripts.ir'), 'utf8')).toBe(`${GENERATED_HEADER}fixture:A::\n  go_to label(fixture:B)\n`);
    writeFileSync(file, 'export default 1;\n');
    await onChange(file);
    await onChange(join(dir, 'data.json'));
    expect(logs).toEqual([`opensinnoh: rebuilt ${join(dir, 'scripts.ir')} (1 labels)`, `opensinnoh: build ${dir}: scripts/a.ts: needs \`export default [label(...), ...]\``, 'opensinnoh:packs-changed fixture']);
  });

  it('the dev server builds scripts.ir at startup, before it serves packs.json, and refuses it while a build is broken', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'opensinnoh-build-')), 'fixture');
    cpSync(join(ROOT, 'packs/fixture'), dir, { recursive: true });
    rmSync(join(dir, 'scripts.ir'));
    mkdirSync(join(dir, 'scripts'));
    const file = join(dir, 'scripts/a.ts');
    writeFileSync(file, A.replaceAll('mod:', 'fixture:').replaceAll('@opensinnoh/script', SCRIPT));
    type Middleware = (req: { url: string }, res: { statusCode: number; setHeader(): void; end(body: string): void }, next: (e?: unknown) => void) => void;
    let use: Middleware = () => {};
    let onChange: (file: string) => Promise<void> | void = () => {};
    let loads = 0;
    const server = {
      watcher: { add() {}, on: (_: string, fn: typeof onChange) => void (onChange = fn) },
      ws: { send() {} },
      middlewares: { use: (fn: Middleware) => void (use = fn) },
      moduleGraph: { invalidateAll() {} },
      ssrLoadModule: (f: string) => import(`${pathToFileURL(f).href}?startup=${loads++}`),
      config: { logger: { info() {}, error() {} } },
    };
    (openSinnohPacksPlugin([dir]).configureServer as unknown as (s: typeof server) => void)(server);
    const get = () =>
      new Promise<{ status: number; body: string }>((done, fail) => {
        const res = { statusCode: 200, setHeader() {}, end: (body: string) => done({ status: res.statusCode, body }) };
        use({ url: '/__opensinnoh/packs.json?packs=fixture' }, res, fail);
      });
    const first = await get();
    expect(first.status).toBe(200);
    expect(JSON.parse(first.body).packs[0].scripts.labels['fixture:A']).toEqual([{ op: 'go_to', args: [{ kind: 'label', id: 'fixture:B' }] }]);
    expect(readFileSync(join(dir, 'scripts.ir'), 'utf8')).toBe(`${GENERATED_HEADER}fixture:A::\n  go_to label(fixture:B)\n`);
    writeFileSync(file, 'export default 1;\n');
    await onChange(file);
    expect(await get()).toEqual({ status: 500, body: `opensinnoh: build ${dir}: scripts/a.ts: needs \`export default [label(...), ...]\`` });
  });
});
