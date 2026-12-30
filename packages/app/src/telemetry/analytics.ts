/**
 * Anonymous usage analytics (docs/decisions.md): PostHog EU Cloud in cookieless mode, events only, through our own address
 * (@opensinnoh/ui/counts, shared with the landing page). Nothing is stored in the browser (no cookie, no storage, no id of
 * ours) unless the player allowed their visits to be linked (link.ts), and nothing is queued: an event offline or a failed
 * request is dropped. Do Not Track and Global Privacy Control send nothing, whatever the player allowed. What is counted
 * depends on no answer, and the setup, Options and docs/privacy.md say so. docs/privacy.md names every event and property (analytics.test.ts checks it).
 *
 * Never in an event: a name, game text, a file's name, a full address, a ROM's hash, or a mod that does not come with
 * OpenSinnoh. What goes in is a number, yes or no, or a word from a fixed list.
 *
 * Only in the production deployment (`initAnalytics`' `enabled`: Vercel's production environment, main.ts): dev,
 * tests, replays and previews send nothing, unless a dev build sets `window.openSinnohTestAnalytics` (the browser spec).
 */
import { commonProps, sendCount, type CountProps } from '@opensinnoh/ui/counts';
import { wordsLanguage, type Language } from '../strings/index.ts';
import { linkId, newSession, setLinked } from './link.ts';

const WHERE_FROM = ['$referring_domain', 'utm_source', 'utm_campaign'] as const;
const STEP = ['step', 'step_number'] as const;

/** Every game event and the only properties it may carry (besides the common ones); any other property is dropped. */
export const EVENTS = {
  // The game opened: once for PostHog's web analytics, which knows only page views, and once under its own name.
  $pageview: ['$current_url', '$pathname', ...WHERE_FROM],
  app_open: WHERE_FROM,
  demo_start: [],
  // The way in.
  rom_page_view: ['returning'],
  rom_refused: ['reason', 'addon', 'returning'],
  rom_import_start: ['addon', 'returning'],
  rom_import_failed: ['reason', 'addon', 'returning'],
  rom_import_done: ['duration', 'addon', 'returning'],
  hgss_addon_enabled: [],
  visits_linked: [],
  setup_answered: ['visual_style', 'angled_camera', 'menu_style'],
  // Playing.
  game_new: ['first'],
  game_continue: ['badges', 'hall_of_fame', 'play_time', 'last_saved', ...STEP],
  play_heartbeat: ['badges', 'hall_of_fame', ...STEP, 'visual_style', 'menu_style', 'speed_up', 'adventures'],
  milestone: ['badges', 'hall_of_fame', ...STEP, 'play_time', 'starter'],
  feature_used: ['feature', 'detail'],
} as const satisfies Record<string, readonly string[]>;

export type GameEvent = keyof typeof EVENTS;

/** Why a file is refused before an import starts (rom-check.ts, main.ts `takeFiles`). */
export type RefusalReason = 'archive' | 'save_file' | 'other_language' | 'other_release' | 'other_game' | 'not_a_rom' | 'too_small' | 'too_large' | 'unreadable' | 'several_files' | 'wrong_place';
/** Why an import that was asked for did not happen (main.ts, import-worker.ts). `crashed`: the browser ended the worker, mostly for its memory. */
export type FailureReason = 'no_space' | 'storage' | 'damaged' | 'unreadable' | 'kept_rom' | 'crashed' | 'not_loaded' | 'other';
/** What `feature_used` counts. `detail`: which cheat, bundled adventure or language. */
export type Feature = 'cheats' | 'sav_export' | 'sav_import' | 'save_export' | 'save_import' | 'photo_mode' | 'adventure' | 'language_changed' | 'app_installed';

let enabled = false;
let version = 'dev';
let gameLanguage: Language | undefined;
let used = new Set<string>();
/**
 * The player's number as the page opened. After a yes the page goes on as it began, so that the way in stays one person's from the
 * ROM page to the finished import; `visits_linked` alone goes out under the new number, as the first day of who comes back. Start
 * playing opens the page again (main.ts goHome): from there on all is linked, the first game too.
 */
let linkedAs: string | null = null;
let session = newSession();

/** Starts analytics: `enabled` only in the production build outside replays (main.ts). */
export function initAnalytics(opts: { enabled: boolean; version: string }): void {
  enabled = opts.enabled;
  version = opts.version;
  gameLanguage = undefined;
  used = new Set();
  linkedAs = enabled ? linkId() : null;
  session = newSession();
}

/** The language of the player's game is known from now on. */
export function countGameLanguage(l: Language | undefined): void {
  gameLanguage = l;
}

/** An import's seconds as a coarse bucket (never the exact time). */
export function durationBucket(ms: number): string {
  const s = ms / 1000;
  return s < 10 ? '<10s' : s < 20 ? '10-20s' : s < 40 ? '20-40s' : s < 80 ? '40-80s' : '80s+';
}

/** Sends one event with its allowed properties and the common ones, or nothing (disabled, or as `sendCount` has it). */
export function track(event: GameEvent, props: CountProps = {}): void {
  // A no counts at once.
  if (linkedAs !== null && linkId() !== linkedAs) linkedAs = null;
  send(event, props, linkedAs);
}

/** The player's word on linking visits (the setup, Options); the error message when storage refuses. */
export function allowLinks(on: boolean): string | null {
  const before = linkId();
  const err = setLinked(on);
  const id = linkId();
  if (id !== null && id !== before) send('visits_linked', {}, id);
  return err;
}

function send(event: GameEvent, props: CountProps, id: string | null): void {
  if (!enabled) return;
  const allowed: readonly string[] = EVENTS[event];
  const own = {
    ...Object.fromEntries(Object.entries(props).filter(([k]) => allowed.includes(k))),
    ...commonProps('game', version),
    installed: matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
    language: wordsLanguage(),
    game_language: gameLanguage,
    linked: id !== null,
  };
  sendCount(event, own, id === null ? undefined : { id, session: session(Date.now()) });
}

/** Something was used: counted once per page load. */
export function feature(name: Feature, detail?: string): void {
  const key = `${name} ${detail}`;
  if (used.has(key)) return;
  used.add(key);
  track('feature_used', { feature: name, detail });
}
