/**
 * Builds the original packs' mod Pokétch apps: each `packs/<pack>/poketch/<app>.ts` to the `<app>.js` beside it, the
 * module the game runs in the sandbox. An app is one self-contained module (type imports only), so building it is
 * stripping its types (TypeScript's transpileModule); `opensinnoh build` takes this over for modders' packs (M4
 * follow-up: bundling with imports). `--check` fails when a committed `.js` is not the build of its `.ts`.
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const PACKS = join(import.meta.dirname, '../packs');

/** The `.ts` sources and their `.js` paths. */
export function poketchAppSources(): { ts: string; js: string }[] {
  return readdirSync(PACKS)
    .map((pack) => join(PACKS, pack, 'poketch'))
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.ts')).sort().map((f) => ({ ts: join(dir, f), js: join(dir, f.replace(/\.ts$/, '.js')) })));
}

export function buildPoketchApp(source: string, file: string): string {
  const out = ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true, removeComments: false },
  });
  if (out.diagnostics?.length) throw new Error(`${file}: ${out.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; ')}`);
  if (/^\s*import\s(?!type\b)/m.test(out.outputText)) throw new Error(`${file}: a Pokétch app module has no imports at run time`);
  return `// Built from ${file.slice(file.lastIndexOf('/') + 1)} by tools/build-poketch-apps.ts. Do not edit.\n${out.outputText}`;
}

if (process.argv[1] === import.meta.filename) {
  const check = process.argv.includes('--check');
  let stale = 0;
  for (const app of poketchAppSources()) {
    const built = buildPoketchApp(readFileSync(app.ts, 'utf8'), app.ts);
    if (check) {
      if (!existsSync(app.js) || readFileSync(app.js, 'utf8') !== built) {
        console.error(`stale: ${app.js} (run pnpm build:poketch-apps)`);
        stale++;
      }
    } else {
      writeFileSync(app.js, built);
      console.log('wrote', app.js);
    }
  }
  if (stale) process.exit(1);
}
