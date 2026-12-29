/**
 * `pnpm film <replay>`: plays a replay to a moment, takes a picture on every game tick and lays them side by side
 * (docs/testing.md, "Filming a moment"). Writes to the gitignored test-artifacts/film by default: with a ROM, the
 * pictures show its content and are never committed.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchReplayBrowser } from '../browser.ts';
import { browserGlArgs } from '../browser-options.ts';
import { REPO_ROOT } from '../../packages/cli/src/browser.ts';
import { shown } from '../../packages/cli/src/workspace.ts';
import { Camera, nameOf, prepare, subjectOf } from './camera.ts';
import { commitOf, filmCommit } from './compare.ts';
import { differs, fold, oddFrames, pairKey, pairs, summary, type FilmReport, type Pair } from './frames.ts';
import { parseFilmArgs, USAGE, VIEWS, type FilmOptions } from './options.ts';
import { openServer } from './server.ts';
import { drawSheet, smallPictures } from './sheet.ts';

type Cleanup = () => Promise<void> | void;

const REPORT = 'film.json';
const times = (count: number) => (count > 1 ? ` ×${count}` : '');

function needFfmpeg(): void {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  } catch {
    throw new Error('--video needs ffmpeg, and it is not installed (macOS: brew install ffmpeg)');
  }
}

/** The frames as a film at the game's own 30 ticks a second. */
function writeVideo(folder: string, first: number, file: string): void {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-start_number', String(first), '-i', join(folder, 'frames', '%06d.png'), '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', file], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** Films what the options ask for. `onCleanup` collects what must be undone, whatever happens; the caller runs it, last first. */
export async function film(options: FilmOptions, onCleanup: (f: Cleanup) => void, say: (text: string) => void): Promise<FilmReport[]> {
  if (options.video) needFfmpeg();
  const commit = options.compare === undefined ? null : commitOf(options.compare);
  const subject = subjectOf(options.replay);
  const out = resolve(options.out ?? join(REPO_ROOT, 'test-artifacts/film', nameOf(options.replay)));
  await prepare(subject);
  const server = await openServer('packs' in subject ? [...subject.packs.dirs.values()] : [], options.port);
  onCleanup(server.close);
  const launch = async () => {
    // The tool ends the browser itself, also on Ctrl+C.
    const session = await launchReplayBrowser({ args: [...browserGlArgs(process.env.OPENSINNOH_TEST_HARDWARE_GPU, process.platform), '--disable-audio-output', '--disable-checker-imaging'], handleSIGINT: false, handleSIGTERM: false });
    let open = true;
    const close = async () => {
      if (open) await session.close();
      open = false;
    };
    onCleanup(close);
    return { browser: session.browser, close };
  };
  const { browser, close } = await launch();
  const camera = new Camera(browser, server.url, subject, options);
  const recording = await camera.record(options.replay, options);
  const reports: FilmReport[] = [];
  for (const view of options.views) {
    const folder = join(out, view);
    for (const old of ['frames', 'sheet.png', 'film.mp4', 'compare.png', REPORT]) rmSync(join(folder, old), { recursive: true, force: true });
    const { frames, controls, ...errors } = await camera.film(view, recording, options.shot, folder);
    const file = (name: string) => join(folder, 'frames', name);
    const runs = options.shot ? frames.map((frame) => ({ frame, count: 1 })) : fold(frames, (f) => f.hash);
    const odd = options.shot ? [] : oddFrames(runs, await smallPictures(browser, runs.map((r) => file(r.frame.file)), VIEWS[view].width, controls));
    const { width, height } = VIEWS[view];
    const title = `${nameOf(options.replay)}, ${view} (${width}x${height}), ${options.look} look${options.angled ? ', angled camera' : ''}, ${options.menus} menus`;
    const report: FilmReport = { title, frames, ...errors, odd, ...(options.shot ? { shots: recording.marks.map((m) => m.name) } : {}) };
    writeFileSync(join(folder, REPORT), JSON.stringify(report, null, 1));
    await drawSheet(browser, title, runs.map(({ frame, count }, i) => ({ label: `${report.shots ? `${report.shots[i]}, ` : ''}tick ${frame.tick}${times(count)}`, pictures: [file(frame.file)], marked: odd.some((o) => o.tick === frame.tick) })), VIEWS[view], join(folder, 'sheet.png'));
    if (options.video) writeVideo(folder, frames[0]!.tick, join(folder, 'film.mp4'));
    say(`${summary(report)}\n  sheet: ${shown(join(folder, 'sheet.png'))}${options.video ? `\n  video: ${shown(join(folder, 'film.mp4'))}` : ''}`);
    reports.push(report);
  }
  if (!commit) return reports;

  // One browser at a time: the other commit's film has its own.
  await close();
  const there = join(out, `at-${commit.slice(0, 10)}`);
  say(`filming the same at ${options.compare} (${commit.slice(0, 10)})…`);
  await filmCommit(commit, options, there, onCleanup);
  const { browser: next } = await launch();
  for (const [i, view] of options.views.entries()) {
    const other = JSON.parse(readFileSync(join(there, view, REPORT), 'utf8')) as FilmReport;
    const both = pairs(reports[i]!.frames, other.frames);
    const cells = options.shot ? both.map((frame) => ({ frame, count: 1 })) : fold(both, pairKey);
    const label = ([a, b]: Pair) => `${a?.tick ?? '–'} | ${b?.tick ?? '–'}`;
    const path = join(out, view, 'compare.png');
    await drawSheet(next, `${reports[i]!.title}: here | at ${options.compare}`, cells.map(({ frame, count }) => ({ label: `${label(frame)}${times(count)}`, pictures: [frame[0] && join(out, view, 'frames', frame[0].file), frame[1] && join(there, view, 'frames', frame[1].file)], marked: differs(frame) })), VIEWS[view], path);
    const different = both.filter(differs);
    say(`${view}, here and at ${options.compare}: ${different.length ? `${different.length} of ${both.length} frames differ, the first at tick ${label(different[0]!)}` : `all ${both.length} frames are the same`}\n  sheet: ${shown(path)}`);
  }
  return reports;
}

/** Runs `use`, then what it registered, last first: also after an error or Ctrl+C. */
async function withCleanup(use: (onCleanup: (f: Cleanup) => void) => Promise<unknown>): Promise<void> {
  const cleanups: Cleanup[] = [];
  let ending: Promise<void> | undefined;
  const end = () =>
    (ending ??= (async () => {
      for (let f = cleanups.pop(); f; f = cleanups.pop()) {
        try {
          await f();
        } catch (e) {
          console.error(`film: cleaning up: ${(e as Error).message}`);
        }
      }
    })());
  let stopped = false;
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]] as const)
    process.on(signal, () => {
      stopped = true;
      void end().then(() => process.exit(code));
    });
  try {
    await use((f) => {
      cleanups.push(f);
      // Something that started while the film was being stopped goes too.
      if (stopped) void Promise.resolve(f()).catch(() => undefined);
    });
  } catch (e) {
    if (!stopped) {
      console.error(`film: ${(e as Error).message}`);
      process.exitCode = 1;
    }
  }
  await end();
}

if (process.argv[1] === import.meta.filename) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) console.log(USAGE);
  else {
    let options: FilmOptions | undefined;
    try {
      options = parseFilmArgs(args);
    } catch (e) {
      console.error(`film: ${(e as Error).message}\n\n${USAGE}`);
      process.exitCode = 1;
    }
    if (options) await withCleanup((onCleanup) => film(options, onCleanup, (text) => console.log(text)));
  }
}
