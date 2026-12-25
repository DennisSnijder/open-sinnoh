/**
 * `pnpm opensinnoh <command>` (check, test, coverage and sweep also give their result as JSON on stdout, check and test only when it is not a terminal):
 *   check <pack> [--all] [--dependency id=path]...      validate records and references (--all: the base's findings too)
 *   test <pack> [--browser] [--replay f]... [--seed n]   run replays headless (and through the app)
 *   import <rom> --output <git-ignored dir> [--base heartgold]   build the base pack from a ROM (HGSS: the hgss asset pack, or with --base heartgold the HeartGold base)
 *   build <pack>                                         compile scripts/*.ts to scripts.ir and poketch/*.ts to .js
 *   new <mod-id> [--base platinum|fixture] [--output d]  a ready-to-run mod folder (default mods/<mod-id>)
 *   eject <label> --pack <mod>                           a label of the mod's base as TypeScript, into its scripts/
 *   pack <mod> [--output file.zip]                       build, check and zip a mod for Options › DATA › Install a mod
 *   dev <pack>... [--port n]                             serve the app with packs (HMR on pack changes, scripts rebuilt)
 *   coverage <pack> [--zones regex] [--base b]           script ops reachable (ROM-wide, or from the zones): real, stub, unknown; per the pack's base game
 *   sweep <pack> [--zones regex] [--ticks n]             load every playable zone headless; errors and stubs per zone
 */
import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { buildPack, writeScripts } from './build-command.ts';
import { checkMod, checkSummary } from './check.ts';
import { coverageReport, coverageSummary } from './coverage.ts';
import { ejectToPack } from './eject-command.ts';
import { loadEngine } from './engine.ts';
import { hgssRomName, importHeartGoldRom, importHgssRom, importRom, importSummary } from './import-command.ts';
import { newMod } from './new-command.ts';
import { packMod, packWarning } from './pack-command.ts';
import { poketchAppFiles, writePoketchApps } from './poketch-build.ts';
import { openSinnohPacksPlugin } from './plugin.ts';
import { sweepSummary, sweepZones } from './sweep.ts';
import { testPack, testSummary } from './test-command.ts';
import { loadWorkspace, readDevStart, readPackDir } from './workspace.ts';

interface Args {
  positional: string[];
  dependencies: Record<string, string>;
  replays: string[];
  flags: Set<string>;
  values: Record<string, string>;
}

export function parseArgs(argv: readonly string[]): Args {
  const args: Args = { positional: [], dependencies: {}, replays: [], flags: new Set(), values: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--dependency') {
      const m = /^([a-z][a-z0-9-]*)=(.+)$/.exec(value());
      if (!m) throw new Error('--dependency expects id=path');
      args.dependencies[m[1]!] = m[2]!;
    } else if (a === '--replay') args.replays.push(value());
    else if (a === '--browser' || a === '--all') args.flags.add(a.slice(2));
    else if (['--seed', '--port', '--output', '--zones', '--ticks', '--base', '--pack'].includes(a)) args.values[a.slice(2)] = value();
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else args.positional.push(a);
  }
  return args;
}

function int(s: string | undefined, name: string): number | undefined {
  if (s === undefined) return undefined;
  if (!/^\d+$/.test(s)) throw new Error(`--${name} must be a non-negative integer`);
  return Number(s);
}

/** The result as JSON for a program that reads the output, and its summary for a person. */
function report(result: object, summary: string): void {
  if (!process.stdout.isTTY) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  process.stderr.write(summary + '\n');
}

const USAGE = 'usage: opensinnoh check <pack> [--all] | test <pack> [--browser] | import <rom> --output <dir> | build <pack> | new <mod-id> [--base b] | eject <label> --pack <mod> | pack <mod> | dev <pack...> | coverage <pack> [--zones re] | sweep <pack> [--zones re] [--ticks n]';

export async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  const args = parseArgs(rest);
  switch (command) {
    case 'check': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error('usage: opensinnoh check <pack> [--all] [--dependency id=path]');
      const result = await checkMod(pack, args.dependencies, args.flags.has('all'));
      report(result, checkSummary(result));
      return result.ok ? 0 : 1;
    }
    case 'test': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error('usage: opensinnoh test <pack> [--browser] [--replay file]... [--seed n]');
      await buildPack(pack);
      const browser = args.flags.has('browser') ? (await import('./browser.ts')).runBrowserReplays : undefined;
      const result = await testPack({
        packDir: pack,
        dependencies: args.dependencies,
        ...(args.replays.length ? { files: args.replays } : {}),
        ...(args.values.seed !== undefined ? { seed: int(args.values.seed, 'seed')! } : {}),
        ...(args.values.output !== undefined ? { output: args.values.output } : {}),
        engine: loadEngine,
        ...(browser ? { browser } : {}),
      });
      report(result, testSummary(result));
      return result.ok ? 0 : 1;
    }
    case 'import': {
      const rom = args.positional[0];
      const output = args.values.output;
      const base = args.values.base;
      if (!rom || !output || (base !== undefined && base !== 'heartgold')) throw new Error('usage: opensinnoh import <rom> --output <git-ignored dir> [--base heartgold]');
      const progress = (line: string) => process.stderr.write(`\r${line.padEnd(30)}`);
      const summary =
        base === 'heartgold' ? await importHeartGoldRom(rom, output, progress) : hgssRomName(rom) !== null ? await importHgssRom(rom, output, progress) : importSummary(await importRom(rom, output, progress));
      process.stderr.write('\n' + summary + '\n');
      return 0;
    }
    case 'build': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error('usage: opensinnoh build <pack>');
      const apps = poketchAppFiles(pack);
      if (!existsSync(join(pack, 'scripts')) && !apps.length) throw new Error(`${pack}: nothing to build (no scripts/*.ts or poketch/*.ts)`);
      if (existsSync(join(pack, 'scripts'))) {
        const r = await writeScripts(pack);
        process.stderr.write(`wrote ${r.file} (${r.labels} labels)\n`);
      }
      const written = writePoketchApps(pack);
      if (apps.length) process.stderr.write(`built ${apps.length} Pokétch app${apps.length === 1 ? '' : 's'}${written.length ? `: wrote ${written.map((f) => relative(process.cwd(), f)).join(', ')}` : ' (up to date)'}\n`);
      return 0;
    }
    case 'new': {
      const id = args.positional[0];
      if (!id || args.positional.length > 1) throw new Error('usage: opensinnoh new <mod-id> [--base platinum|fixture] [--output <dir>]');
      const r = await newMod(id, args.values.base ?? 'platinum', args.values.output);
      process.stderr.write(`made ${relative(process.cwd(), r.dir)}: ${r.files.join(', ')}\nplay it: pnpm opensinnoh dev ${relative(process.cwd(), r.dir)} (then open the ${id} link it prints)\n`);
      return 0;
    }
    case 'eject': {
      const label = args.positional[0];
      const pack = args.values.pack;
      if (!label || !pack || args.positional.length > 1) throw new Error('usage: opensinnoh eject <label> --pack <mod> [--dependency id=path]');
      const r = ejectToPack(label, pack, args.dependencies);
      process.stderr.write(`wrote ${relative(process.cwd(), r.file)} (${r.labels.length} labels from ${r.from})\n`);
      return 0;
    }
    case 'pack': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error('usage: opensinnoh pack <mod> [--output file.zip] [--dependency id=path]');
      const r = await packMod(pack, args.dependencies, args.values.output);
      process.stderr.write(`wrote ${relative(process.cwd(), r.file)} (${r.files.length} files, ${(r.bytes / 1024).toFixed(1)} kB): ${r.files.join(', ')}\n`);
      const warning = packWarning(r);
      if (warning) process.stderr.write(warning + '\n');
      return 0;
    }
    case 'coverage': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error('usage: opensinnoh coverage <pack> [--zones regex] [--base platinum|heartgold]');
      const result = coverageReport(pack, args.dependencies, args.values.zones ?? null);
      if (args.values.base !== undefined && args.values.base !== result.base) throw new Error(`${pack} is a ${result.base} pack, not ${args.values.base}`);
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      process.stderr.write(coverageSummary(result) + '\n');
      return result.realMissing.length ? 1 : 0;
    }
    case 'sweep': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error('usage: opensinnoh sweep <pack> [--zones regex] [--ticks n]');
      const ws = loadWorkspace(pack, args.dependencies);
      const result = sweepZones(ws.packs, await loadEngine(), {
        ...(args.values.ticks !== undefined ? { ticks: int(args.values.ticks, 'ticks')! } : {}),
        ...(args.values.zones !== undefined ? { zones: new RegExp(args.values.zones) } : {}),
      });
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      process.stderr.write(sweepSummary(result) + '\n');
      return result.failed === 0 ? 0 : 1;
    }
    case 'dev': {
      if (!args.positional.length) throw new Error('usage: opensinnoh dev <pack>... [--port n]');
      const port = int(args.values.port, 'port') ?? 5173;
      const server = await createServer({ root: resolve(import.meta.dirname, '../../..'), plugins: [openSinnohPacksPlugin(args.positional, args.dependencies)], server: { host: '127.0.0.1', port, strictPort: true } });
      await server.listen();
      server.printUrls();
      // Without ?packs the app shows the ROM page; this URL opens the served packs, and a mod's dev.json gives a
      // link that starts the new game at its content (the app's ?at=).
      const ids = args.positional.map((d) => readPackDir(resolve(d)).manifest.id);
      const packs = `http://127.0.0.1:${port}/?packs=${ids.join(',')}`;
      process.stdout.write(`  ➜  Packs:   ${packs}\n`);
      for (const [i, dir] of args.positional.entries()) {
        const at = readDevStart(resolve(dir));
        if (at !== null) process.stdout.write(`  ➜  ${ids[i]}: ${packs}&at=${at}\n`);
      }
      return new Promise(() => {});
    }
    default:
      process.stderr.write(USAGE + '\n');
      return command === undefined || command === 'help' ? 0 : 1;
  }
}

// Run as a script (a file URL on every OS: `file:///D:/…` on Windows).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    // Exit once stdout has drained: a pipe takes large JSON (check on Platinum) in several writes.
    (code) => process.stdout.write('', () => process.exit(code)),
    (e: Error) => {
      process.stderr.write(`opensinnoh: ${e.message}\n`);
      process.exit(1);
    },
  );
}
