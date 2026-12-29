/**
 * Films a replay: the existing runner plays it once in a page and what reached the game is kept (in-page.ts), then each view
 * plays that up to the first mark and takes a picture after every tick up to the last.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { parseReplay } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver, REPO_ROOT } from '../../packages/cli/src/browser.ts';
import { fileReplayResolver, loadWorkspace, shown } from '../../packages/cli/src/workspace.ts';
import { runReplay } from '../../tests/browser/replay.ts';
import { seedRomImport } from '../../tests/browser/seed.ts';
import { anchoredDriver, chainAnchor } from '../../tests/integration/checkpoints-anchors.ts';
import { prepareRomCache, romSlice } from '../../tests/rom.ts';
import type { Box, Frame } from './frames.ts';
import { installFilm, type Recorded } from './in-page.ts';
import { VIEWS, type FilmOptions, type ViewName } from './options.ts';
import { serveTestFiles } from './server.ts';

export const FIRST = 'film-start';
export const LAST = 'film-end';
/** Ticks drawn before the first picture, so what fades and eases in is where it would be. */
const LEAD = 60;
const SEED = 1;
const STOP = 'the last mark is reached';

/** What is filmed: a pack without a ROM (the replay lies in its folder), or the imported ROM. */
export type Subject = { packs: ReturnType<typeof loadWorkspace> } | { rom: true };

/** The pack folder a replay file lies in, or the ROM. */
export function subjectOf(replay: string): Subject {
  if (!existsSync(replay)) throw new Error(`no such replay: ${replay}`);
  for (let dir = dirname(resolve(replay)); dir !== dirname(dir); dir = dirname(dir)) if (existsSync(join(dir, 'pack.json'))) return { packs: loadWorkspace(dir) };
  if (!process.env.OPENSINNOH_NDS_ROM) throw new Error(`${replay} is not in a pack's folder, so it plays the ROM: set OPENSINNOH_NDS_ROM to its path`);
  return { rom: true };
}

export interface Mark {
  name: string;
  tick: number;
}

export interface Recording {
  entries: Recorded[];
  marks: Mark[];
  /** The game at the last mark, which every view must reach too. */
  end: string;
}

/** The names of the marks the film takes, from the replay's own `screenshot` lines. */
export function marksOf(text: string, shot: boolean): string[] {
  const names = parseReplay(text).lines.flatMap(({ action }) => (action.type === 'screenshot' ? [action.name] : []));
  if (shot) {
    if (!names.length) throw new Error('--shot takes a still at each "+0 screenshot <name>" line, and the replay has none');
    return names;
  }
  const at = [FIRST, LAST].map((name) => names.filter((n) => n === name).length);
  if (at[0] !== 1 || at[1] !== 1 || names.indexOf(FIRST) > names.indexOf(LAST)) throw new Error(`a film runs from the replay's "+0 screenshot ${FIRST}" line to its "+0 screenshot ${LAST}" line: it needs one of each, in that order`);
  return [FIRST, LAST];
}

/** The replay without its `from` line and a `+0 reload` right after it: the save stands in for both (tests/integration/checkpoints-anchors.ts). */
export function textFromSave(text: string): string {
  const replay = parseReplay(text);
  const lines = text.split('\n');
  if (replay.from) lines[replay.from.line - 1] = '#';
  const first = replay.lines[0];
  if (!replay.setup.length && first?.action.type === 'reload' && 'after' in first.at && first.at.after === 0) lines[first.line - 1] = '#';
  return lines.join('\n');
}

/** `--from`: a save file's text, or the save of a story checkpoint (`cp4`, `cp4:2`), played now when it is not kept yet. */
async function startSave(from: string): Promise<string> {
  if (existsSync(from)) {
    const save = readFileSync(from, 'utf8');
    if ((JSON.parse(save) as Partial<SaveEnvelope>).format !== 'lantern-nds-save') throw new Error(`--from ${from}: not a save exported by the game (Options, Data)`);
    return save;
  }
  const m = /^([a-z0-9-]+?)(?:\.replay)?(?::(\d+))?$/.exec(from);
  const file = m && `${m[1]}.replay`;
  if (!file || !existsSync(join(REPO_ROOT, 'tests/rom-replays', file))) throw new Error(`--from ${from}: no such save file, and no replay of that name in tests/rom-replays`);
  return chainAnchor(file, Number(m[2] ?? SEED));
}

export class Camera {
  constructor(
    private readonly browser: Browser,
    private readonly baseURL: string,
    private readonly subject: Subject,
    private readonly options: Pick<FilmOptions, 'look' | 'angled' | 'menus'>,
  ) {}

  /** A page with the game open, its clock the film's. */
  private async open(view: ViewName, errors: { page: string[]; console: string[] }): Promise<Page> {
    const { width, height, dpr, touch } = VIEWS[view];
    const context = await this.browser.newContext({ baseURL: this.baseURL, viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch, locale: 'en-US', serviceWorkers: 'block' });
    await context.addInitScript('globalThis.__name = (f) => f'); // tsx names functions with a helper the page lacks
    await context.addInitScript(installFilm);
    await serveTestFiles(context);
    // The dev server's own connection: it would reload the page when a file changes or the server finds a new dependency.
    await context.routeWebSocket(() => true, () => {});
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.page.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.console.push(m.text()));
    if ('rom' in this.subject) await seedRomImport(page);
    await page.goto('packs' in this.subject ? `/?packs=${[...this.subject.packs.dirs.keys()].join(',')}&replay` : '/?replay');
    await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 }).catch((e: Error) => {
      throw new Error(`the game did not open: ${[...errors.page, ...errors.console].join('; ') || e.message}`);
    });
    await page.evaluate(({ look, angled, menus }) => {
      const dev = window as unknown as { openSinnohEnhanced?: (look: string | null) => void; openSinnohMenus?: (style: string) => void };
      const seen = [...(look === 'ds' ? [] : [look]), ...(angled ? ['follow'] : [])];
      if (seen.length) dev.openSinnohEnhanced!(seen.join(','));
      if (menus === 'original') return;
      if (!dev.openSinnohMenus) throw new Error('this commit cannot show the modern menus in a replay (no openSinnohMenus in packages/app/src/ui/index.ts)');
      dev.openSinnohMenus(menus);
    }, this.options);
    return page;
  }

  async record(replay: string, options: Pick<FilmOptions, 'from' | 'shot'>): Promise<Recording> {
    const text = readFileSync(replay, 'utf8');
    const names = marksOf(text, options.shot);
    const save = options.from === undefined ? null : await startSave(options.from);
    const errors = { page: [], console: [] };
    const page = await this.open('desktop', errors);
    try {
      await page.evaluate(() => window.openSinnohFilm!.record());
      const driver = pageDriver(page, '', '');
      const marks: Mark[] = [];
      let end = '';
      const result = await runReplay(save === null ? driver : anchoredDriver(driver, save), save === null ? text : textFromSave(text), {
        registries: loadGamePacks('packs' in this.subject ? this.subject.packs.packs : [romSlice().pack]).registries,
        seed: SEED,
        repeat: false,
        name: shown(resolve(replay)),
        resolve: fileReplayResolver,
        beforeLineAt: ['screenshot'],
        async beforeLine({ action }, tick) {
          if (action.type === 'screenshot' && names.includes(action.name)) marks.push({ name: action.name, tick });
          if (marks.length < names.length) return false;
          end = await page.evaluate(() => window.openSinnohFilm!.snapshot());
          throw new Error(STOP);
        },
      });
      if (!end) throw new Error(result.error ?? 'the replay ended before its last mark');
      return { entries: await page.evaluate(() => window.openSinnohFilm!.recorded()), marks, end };
    } finally {
      await page.context().close();
    }
  }

  /** Films one view into `<folder>/frames`. */
  async film(view: ViewName, { entries, marks, end }: Recording, shot: boolean, folder: string): Promise<{ frames: Frame[]; controls: Box[]; pageErrors: string[]; consoleErrors: string[] }> {
    const errors = { page: [] as string[], console: [] as string[] };
    const page = await this.open(view, errors);
    try {
      mkdirSync(join(folder, 'frames'), { recursive: true });
      const frames: Frame[] = [];
      const picture = () => page.screenshot({ animations: 'allow', caret: 'initial' });
      let last: Buffer = Buffer.alloc(0);
      const take = async (tick: number, name: string) => {
        // A picture that is new is taken until it comes out the same twice: the browser may still have been drawing the first.
        let png = await picture();
        for (let before = last, tries = 0; !png.equals(before); tries++) {
          if (tries === 10) throw new Error(`tick ${tick}: the picture keeps changing while the clock stands still`);
          before = png;
          png = await picture();
        }
        last = png;
        const file = `${name}.png`;
        writeFileSync(join(folder, 'frames', file), png);
        frames.push({ tick, file, hash: createHash('sha1').update(png).digest('hex') });
      };
      /** Plays on to `tick`, its last ticks drawn. */
      let at = 0;
      const to = async (tick: number) => {
        const from = Math.max(at, tick - LEAD);
        await page.evaluate(([entries, from, ticks]) => window.openSinnohFilm!.play(entries, from).then(() => window.openSinnohFilm!.film(ticks)), [at ? null : entries, from, tick - from] as const);
        at = tick;
        await page.evaluate(() => window.openSinnohFilm!.settle());
      };
      await page.evaluate(() => window.openSinnohFilm!.hold());
      if (shot) for (const mark of marks) await to(mark.tick).then(() => take(mark.tick, mark.name));
      else {
        const [first, last] = marks as [Mark, Mark];
        const name = (tick: number) => String(tick).padStart(6, '0');
        await to(first.tick);
        await take(first.tick, name(first.tick));
        for (let tick = first.tick + 1; tick <= last.tick; tick++) {
          await page.evaluate(() => window.openSinnohFilm!.film(1));
          await take(tick, name(tick));
        }
      }
      if ((await page.evaluate(() => window.openSinnohFilm!.snapshot())) !== end) throw new Error(`${view}: the film did not end where the replay does, so its frames are not to be trusted`);
      return { frames, controls: await page.evaluate(() => window.openSinnohFilm!.controls()), pageErrors: errors.page, consoleErrors: errors.console };
    } catch (e) {
      const said = [...errors.page, ...errors.console];
      throw said.length ? new Error(`${(e as Error).message}\n  the page said: ${said.join('\n  ')}`, { cause: e }) : e;
    } finally {
      await page.context().close();
    }
  }
}

/** The ROM import the pages read, made once and kept (tests/rom.ts). */
export const prepare = async (subject: Subject): Promise<void> => void ('rom' in subject && (await prepareRomCache({ full: true })));

export const nameOf = (replay: string): string => basename(replay, '.replay');
