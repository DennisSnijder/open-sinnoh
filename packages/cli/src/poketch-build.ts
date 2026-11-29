/**
 * A pack's mod Pokétch apps (`poketch/*.ts`, contracts `PoketchAppRecord`), built to the `.js` beside each: the module
 * the game runs in the sandbox. An app is one self-contained module (type imports only), so building it is stripping
 * its types (TypeScript's transpileModule). `opensinnoh build`, `dev` (at start and on every save) and `pack` build them.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import ts from 'typescript';

/** A pack folder's app sources and the `.js` each builds to. */
export function poketchAppFiles(packDir: string): { ts: string; js: string }[] {
  const dir = join(resolve(packDir), 'poketch');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => ({ ts: join(dir, f), js: join(dir, f.replace(/\.ts$/, '.js')) }));
}

/** The `.js` of one app's TypeScript; throws for a syntax error or an import that stays at run time. */
export function buildPoketchApp(source: string, file: string): string {
  const out = ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true, removeComments: false },
  });
  if (out.diagnostics?.length) throw new Error(`${file}: ${out.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; ')}`);
  if (/^\s*import\s(?!type\b)/m.test(out.outputText)) throw new Error(`${file}: a Pokétch app is one module: import only types (\`import type\`)`);
  return `// Built from ${basename(file)} by \`opensinnoh build\`. Do not edit: change the TypeScript and build again.\n${out.outputText}`;
}

/** Builds every app of the pack; writes only the `.js` files that change, and returns them. */
export function writePoketchApps(packDir: string): string[] {
  const written: string[] = [];
  for (const app of poketchAppFiles(packDir)) {
    const built = buildPoketchApp(readFileSync(app.ts, 'utf8'), app.ts);
    if (existsSync(app.js) && readFileSync(app.js, 'utf8') === built) continue;
    writeFileSync(app.js, built);
    written.push(app.js);
  }
  return written;
}
