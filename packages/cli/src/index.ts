/**
 * `pnpm opensinnoh <command>`: the commands and what each takes are `COMMANDS` below, which `--help` prints. check, test,
 * coverage and sweep also give their result as JSON on stdout, check and test only when it is not a terminal.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { buildPack, writeScripts } from './build-command.ts';
import { checkBuilt, checkMod, checkSummary } from './check.ts';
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
import { loadWorkspace, readDevStart, readPackDir, shown } from './workspace.ts';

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
    else if (['--browser', '--all', '--no-build', '--help'].includes(a)) args.flags.add(a.slice(2));
    else if (a === '-h') args.flags.add('help');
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

interface Command {
  /** What to type after the command's name. */
  takes: string;
  /** One line: what it does. */
  does: string;
  options?: readonly (readonly [string, string])[];
  /** It builds the pack, which runs the TypeScript in its scripts/ on this computer. */
  runsCode?: true;
}

const DEPENDENCY = ['--dependency <id>=<folder>', 'where a pack it needs is, when it is not beside it, in packs/ or in .opensinnoh-cache/'] as const;
const ZONES = ['--zones <regex>', 'only the zones whose id matches'] as const;

export const COMMANDS: Record<string, Command> = {
  new: { takes: '<mod-id>', does: 'make a mod that runs as it is, in mods/<mod-id>', options: [['--base platinum|fixture', 'the game it is for (platinum)'], ['--output <folder>', 'make it there instead']] },
  dev: { takes: '<mod>...', does: 'play with the mods; an edit you save shows in the running game', options: [['--port <n>', 'the port to serve on (5173)'], DEPENDENCY], runsCode: true },
  check: {
    takes: '<mod>',
    does: 'find what is wrong with a mod, or will not do what you expect',
    options: [['--no-build', "check scripts.ir as it is and run nothing of the mod: for a stranger's mod"], ['--all', "show the base game's own findings too"], DEPENDENCY],
    runsCode: true,
  },
  test: {
    takes: '<mod>',
    does: "play the mod's replays without a screen and say which fail",
    options: [['--browser', 'in the real game too, with screenshots'], ['--replay <file>', 'only this replay (give it again for more)'], ['--seed <n>', 'the seed of the random numbers (1)'], ['--output <folder>', 'where the results go'], DEPENDENCY],
    runsCode: true,
  },
  build: { takes: '<mod>', does: 'compile scripts/*.ts to scripts.ir and poketch/*.ts to .js', runsCode: true },
  pack: { takes: '<mod>', does: 'check the mod and make the .zip that players install', options: [['--output <file.zip>', 'write it there instead'], DEPENDENCY], runsCode: true },
  eject: { takes: '<label> --pack <mod>', does: "write one of the game's scripts into the mod as TypeScript, to change it", options: [DEPENDENCY] },
  import: { takes: '<rom.nds> --output <folder>', does: 'get the base game (or the HGSS asset pack) out of your ROM, into a folder git ignores', options: [['--base heartgold', 'a HeartGold ROM as a base game of its own']] },
  coverage: { takes: '<pack>', does: 'count the script commands the scripts use: done, stubbed or unknown', options: [ZONES, ['--base platinum|heartgold', 'fail unless the pack is of that game'], DEPENDENCY] },
  sweep: { takes: '<pack>', does: 'load every zone without a screen and list what fails', options: [ZONES, ['--ticks <n>', 'how long to stay in each'], DEPENDENCY] },
};

const usage = (name: string) => `usage: opensinnoh ${name} ${COMMANDS[name]!.takes}${COMMANDS[name]!.options ? ' [options]' : ''}`;
/** A command typed wrong. */
const wrong = (name: string) => `${usage(name)}\n(opensinnoh ${name} --help says more)`;
const table = (rows: readonly (readonly [string, string])[]) => rows.map(([a, b]) => `  ${a.padEnd(Math.max(...rows.map(([x]) => x.length)))}  ${b}\n`).join('');

/** The help of one command, or of them all: one line each. */
export function help(name?: string): string {
  if (name !== undefined) {
    const { does, options, runsCode } = COMMANDS[name]!;
    const code = runsCode ? `\nIt runs the TypeScript in the mod's scripts/ on your computer. For a mod you did not write, use ${name === 'check' ? '' : 'check '}--no-build\nor install its .zip in the game.\n` : '';
    return `${usage(name)}\n\n${does[0]!.toUpperCase()}${does.slice(1)}.\n${options ? `\n${table(options)}` : ''}${code}`;
  }
  const running = Object.keys(COMMANDS).filter((c) => COMMANDS[c]!.runsCode);
  return `usage: pnpm opensinnoh <command>\n\n${table(Object.entries(COMMANDS).map(([c, { does }]) => [c, does]))}
opensinnoh <command> --help says what a command takes. The guide: docs/modding.md.

${running.slice(0, -1).join(', ')} and ${running.at(-1)} run the mod's own code on your computer. To look at a mod you did not
write, use check --no-build, which runs none of it, or install its .zip in the game, which keeps it in a sandbox.
`;
}

export async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || command === 'help' || command === '--help' || command === '-h') {
    const about = rest[0];
    process.stdout.write(help(about !== undefined && Object.hasOwn(COMMANDS, about) ? about : undefined));
    return 0;
  }
  if (!Object.hasOwn(COMMANDS, command)) {
    process.stderr.write(`opensinnoh: there is no command ${command}\n\n${help()}`);
    return 1;
  }
  const args = parseArgs(rest);
  if (args.flags.has('help')) {
    process.stdout.write(help(command));
    return 0;
  }
  switch (command) {
    case 'check': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error(wrong('check'));
      const all = args.flags.has('all');
      const result = args.flags.has('no-build') ? checkBuilt(pack, args.dependencies, all) : await checkMod(pack, args.dependencies, all);
      report(result, checkSummary(result));
      return result.ok ? 0 : 1;
    }
    case 'test': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error(wrong('test'));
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
      if (!rom || !output || (base !== undefined && base !== 'heartgold')) throw new Error(wrong('import'));
      const progress = (line: string) => process.stderr.write(`\r${line.padEnd(30)}`);
      const summary =
        base === 'heartgold' ? await importHeartGoldRom(rom, output, progress) : hgssRomName(rom) !== null ? await importHgssRom(rom, output, progress) : importSummary(await importRom(rom, output, progress));
      process.stderr.write('\n' + summary + '\n');
      return 0;
    }
    case 'build': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error(wrong('build'));
      const apps = poketchAppFiles(pack);
      if (!existsSync(join(pack, 'scripts')) && !apps.length) throw new Error(`${pack}: nothing to build (no scripts/*.ts or poketch/*.ts)`);
      if (existsSync(join(pack, 'scripts'))) {
        const r = await writeScripts(pack);
        process.stderr.write(`wrote ${r.file} (${r.labels} labels)\n`);
      }
      const written = writePoketchApps(pack);
      if (apps.length) process.stderr.write(`built ${apps.length} Pokétch app${apps.length === 1 ? '' : 's'}${written.length ? `: wrote ${written.map((f) => shown(f)).join(', ')}` : ' (up to date)'}\n`);
      return 0;
    }
    case 'new': {
      const id = args.positional[0];
      if (!id || args.positional.length > 1) throw new Error(wrong('new'));
      const r = await newMod(id, args.values.base ?? 'platinum', args.values.output);
      process.stderr.write(`made ${shown(r.dir)}: ${r.files.join(', ')}\nplay it: pnpm opensinnoh dev ${shown(r.dir)} (then open the ${id} link it prints)\n`);
      return 0;
    }
    case 'eject': {
      const label = args.positional[0];
      const pack = args.values.pack;
      if (!label || !pack || args.positional.length > 1) throw new Error(wrong('eject'));
      const r = ejectToPack(label, pack, args.dependencies);
      process.stderr.write(`wrote ${shown(r.file)} (${r.labels.length} labels from ${r.from})\n`);
      return 0;
    }
    case 'pack': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error(wrong('pack'));
      const r = await packMod(pack, args.dependencies, args.values.output);
      process.stderr.write(`wrote ${shown(r.file)} (${r.files.length} files, ${(r.bytes / 1024).toFixed(1)} kB): ${r.files.join(', ')}\n`);
      const warning = packWarning(r);
      if (warning) process.stderr.write(warning + '\n');
      return 0;
    }
    case 'coverage': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error(wrong('coverage'));
      const result = coverageReport(pack, args.dependencies, args.values.zones ?? null);
      if (args.values.base !== undefined && args.values.base !== result.base) throw new Error(`${pack} is a ${result.base} pack, not ${args.values.base}`);
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      process.stderr.write(coverageSummary(result) + '\n');
      return result.realMissing.length ? 1 : 0;
    }
    case 'sweep': {
      const pack = args.positional[0];
      if (!pack || args.positional.length > 1) throw new Error(wrong('sweep'));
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
      if (!args.positional.length) throw new Error(wrong('dev'));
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
      throw new Error(`${command} is in COMMANDS and does nothing`);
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
