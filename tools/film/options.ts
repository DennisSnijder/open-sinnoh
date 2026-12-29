/** The command line of `pnpm film` (tools/film/index.ts). */
import { parseArgs } from 'node:util';

/** The screens a film is made on: their CSS size, and the pixel ratio such a device has. Touch on all but the desktop. */
export const VIEWS = {
  desktop: { width: 1280, height: 800, dpr: 1, touch: false },
  phone: { width: 390, height: 844, dpr: 3, touch: true },
  'phone-side': { width: 844, height: 390, dpr: 3, touch: true },
  tablet: { width: 820, height: 1180, dpr: 2, touch: true },
  'tablet-side': { width: 1180, height: 820, dpr: 2, touch: true },
} as const;
export type ViewName = keyof typeof VIEWS;
const LOOKS = ['ds', 'subtle', 'cinematic'] as const;
const MENUS = ['original', 'modern'] as const;

export interface FilmOptions {
  replay: string;
  views: ViewName[];
  look: (typeof LOOKS)[number];
  /** The angled camera. */
  angled: boolean;
  menus: (typeof MENUS)[number];
  /** A story checkpoint (`cp4`, `cp4:2` for seed 2) or a save file. */
  from?: string;
  shot: boolean;
  video: boolean;
  /** A git ref. */
  compare?: string;
  out?: string;
  port?: number;
}

export const USAGE = `Usage: pnpm film <replay file> [options]

Films the ticks between the replay's "+0 screenshot film-start" and "+0 screenshot film-end" lines.

  --view ${Object.keys(VIEWS).join('|')}   the screen (default desktop); may be given several times
  --look ${LOOKS.join('|')}            the visual style (default ds)
  --angled                       with the angled camera
  --menus ${MENUS.join('|')}       the menus (default original)
  --from <checkpoint or save>    start at a story checkpoint (cp4, or cp4:2 for seed 2) or a save file, in place of
                                 the replay's "from" line
  --shot                         one still at each "screenshot" line instead of a film
  --video                        also an mp4 (needs ffmpeg)
  --compare <git ref>            film the same on that commit too, and draw both sheets side by side
  --out <folder>                 default test-artifacts/film/<replay>
  --port <n>                     the dev server's port: the server running there, or a new one`;

function oneOf<T extends string>(option: string, value: string, allowed: readonly T[]): T {
  if (!(allowed as readonly string[]).includes(value)) throw new Error(`--${option} ${value}: expected ${allowed.join(', ')}`);
  return value as T;
}

export function parseFilmArgs(args: string[]): FilmOptions {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      view: { type: 'string', multiple: true, default: ['desktop'] },
      look: { type: 'string', default: 'ds' },
      angled: { type: 'boolean', default: false },
      menus: { type: 'string', default: 'original' },
      from: { type: 'string' },
      shot: { type: 'boolean', default: false },
      video: { type: 'boolean', default: false },
      compare: { type: 'string' },
      out: { type: 'string' },
      port: { type: 'string' },
    },
  });
  if (positionals.length !== 1) throw new Error(positionals.length ? `one replay file at a time, got ${positionals.join(', ')}` : 'which replay file?');
  if (values.shot && values.video) throw new Error('--video needs a film: leave out --shot');
  // A ref goes to git as an argument of its own: never as an option.
  if (values.compare !== undefined && !/^[^-\s]\S*$/.test(values.compare)) throw new Error(`--compare ${values.compare}: expected a git ref`);
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error(`--port ${values.port}: expected a port (1–65535)`);
  return {
    replay: positionals[0]!,
    views: [...new Set(values.view.map((v) => oneOf('view', v, Object.keys(VIEWS) as ViewName[])))],
    look: oneOf('look', values.look, LOOKS),
    angled: values.angled,
    menus: oneOf('menus', values.menus, MENUS),
    shot: values.shot,
    video: values.video,
    ...(values.from === undefined ? {} : { from: values.from }),
    ...(values.compare === undefined ? {} : { compare: values.compare }),
    ...(values.out === undefined ? {} : { out: values.out }),
    ...(port === undefined ? {} : { port }),
  };
}
