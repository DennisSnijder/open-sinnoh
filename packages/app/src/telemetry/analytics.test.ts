import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COOKIELESS_ID, COUNTS_KEY, COUNTS_PATH } from '@opensinnoh/ui/counts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS as SITE_EVENTS, track as trackSite } from '../../../../site/src/analytics.ts';
import { strings } from '../strings/all.ts';
import { countGameLanguage, durationBucket, EVENTS, feature, initAnalytics, track } from './analytics.ts';

const root = (file: string) => readFileSync(join(import.meta.dirname, '../../../..', file), 'utf8');

/** What every event of the site carries (`language` and the rest are the game's), as JSON has it: what is not known is not there. */
const COMMON = ['site', 'version', 'device', 'viewport', '$browser', '$browser_version', '$os', '$cookieless_mode', '$process_person_profile', '$host', '$raw_user_agent', '$timezone'];
const GAME_COMMON = [...COMMON, 'installed', 'language', 'linked'];
/** What a linked visit has besides (link.test.ts). */
const LINKED = ['$session_id', '$ip', '$geoip_disable'];

let sent: { url: string; init: RequestInit }[];
let storageTouched: string[];

/** A storage or cookie jar that records any access; the page's `referrer` may be read. */
const watched = (name: string, readable: Record<string, unknown> = {}) =>
  new Proxy(
    {},
    {
      get: (_t, k) => {
        if (typeof k === 'string' && k in readable) return readable[k];
        storageTouched.push(`${name}.${String(k)}`);
        return () => null;
      },
      set: (_t, k) => {
        storageTouched.push(`${name}.${String(k)}=`);
        return true;
      },
    },
  );

function browser(nav: { doNotTrack?: string | null; globalPrivacyControl?: boolean; onLine?: boolean } = {}, host = 'play.opensinnoh.com'): void {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0', maxTouchPoints: 0, doNotTrack: null, onLine: true, ...nav });
  vi.stubGlobal('location', { host, hostname: host, origin: `https://${host}`, pathname: '/', search: '?utm_source=youtube&secret=1' });
  vi.stubEnv('VITE_OPENSINNOH_RELEASE', 'abc1234def');
  vi.stubGlobal('screen', { width: 390, height: 844 });
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' }));
  vi.stubGlobal('localStorage', watched('localStorage'));
  vi.stubGlobal('sessionStorage', watched('sessionStorage'));
  vi.stubGlobal('indexedDB', watched('indexedDB'));
  vi.stubGlobal('document', watched('document', { referrer: 'https://www.reddit.com/r/emulation/comments/abc' }));
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return Promise.resolve(new Response(''));
  });
}

const events = () => sent.map((s) => JSON.parse(s.init.body as string) as { api_key: string; event: string; distinct_id: string; properties: Record<string, unknown> });

beforeEach(() => {
  sent = [];
  storageTouched = [];
  initAnalytics({ enabled: true, version: 'abc1234' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  initAnalytics({ enabled: false, version: 'dev' });
});

describe('track', () => {
  it('sends a cookieless event to our own address with the allowed properties only, touching no storage', () => {
    browser();
    track('rom_import_done', { duration: '10-20s', addon: false, returning: false, sha1: 'deadbeef', name: 'Kai' });
    track('milestone', { badges: 3, hall_of_fame: 0, zone: 'x' });
    track('app_open', { anything: 1 });
    expect(sent.map((s) => s.url)).toEqual([COUNTS_PATH, COUNTS_PATH, COUNTS_PATH]);
    expect(sent[0]!.init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer' });
    const [done, milestone, open] = events();
    expect(done).toMatchObject({ api_key: COUNTS_KEY, event: 'rom_import_done', distinct_id: COOKIELESS_ID });
    expect(Object.keys(done!.properties).sort()).toEqual([...GAME_COMMON, 'duration', 'addon', 'returning'].sort());
    expect(done!.properties).toMatchObject({ duration: '10-20s', addon: false, site: 'game', version: 'abc1234', device: 'phone', installed: false, viewport: 'small', language: 'en', $browser: 'Firefox', $browser_version: 146, $os: 'Linux', $cookieless_mode: true, $process_person_profile: false });
    expect(Object.keys(milestone!.properties).sort()).toEqual([...GAME_COMMON, 'badges', 'hall_of_fame'].sort());
    expect(Object.keys(open!.properties).sort()).toEqual([...GAME_COMMON].sort());
    expect(storageTouched).toEqual([]);
  });

  it("carries the game's language once it is known", () => {
    browser();
    countGameLanguage('ja');
    track('app_open');
    expect(events()[0]!.properties).toMatchObject({ language: 'en', game_language: 'ja' });
  });

  it('sends nothing under Do Not Track, Global Privacy Control, offline or when disabled', () => {
    for (const nav of [{ doNotTrack: '1' }, { globalPrivacyControl: true }, { onLine: false }]) {
      browser(nav);
      track('app_open');
      browser(nav, 'opensinnoh.com');
      trackSite('$pageview');
      vi.unstubAllGlobals();
    }
    browser();
    initAnalytics({ enabled: false, version: 'abc1234' });
    track('app_open');
    expect(sent).toEqual([]);
    expect(storageTouched).toEqual([]);
  });

  it('drops a failed request silently', async () => {
    browser();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(() => track('app_open')).not.toThrow();
    await Promise.resolve();
  });

  it('counts a feature once per page load', () => {
    browser();
    for (const detail of ['on', 'walls', 'on']) feature('cheats', detail);
    feature('photo_mode');
    feature('photo_mode');
    expect(events().map((e) => [e.event, e.properties.feature, e.properties.detail])).toEqual([
      ['feature_used', 'cheats', 'on'],
      ['feature_used', 'cheats', 'walls'],
      ['feature_used', 'photo_mode', undefined],
    ]);
  });
});

it('buckets import times coarsely', () => {
  expect([5_000, 15_400, 25_000, 60_000, 200_000].map(durationBucket)).toEqual(['<10s', '10-20s', '20-40s', '40-80s', '80s+']);
});

describe('opensinnoh.com', () => {
  it('sends its page view without what follows a ?, and only from itself', () => {
    browser({}, 'opensinnoh.com');
    vi.stubGlobal('window', {});
    trackSite('$pageview');
    trackSite('github_click');
    browser({}, 'preview.example.test');
    trackSite('$pageview');
    const [view, click] = events();
    expect(sent.map((s) => s.url)).toEqual([COUNTS_PATH, COUNTS_PATH]);
    expect(view!.properties).toMatchObject({ site: 'landing', version: 'abc1234', $current_url: 'https://opensinnoh.com/', $pathname: '/', $referring_domain: 'www.reddit.com', utm_source: 'youtube' });
    expect(JSON.stringify(view)).not.toMatch(/secret|emulation/);
    expect(Object.keys(view!.properties).sort()).toEqual([...COMMON, '$current_url', '$pathname', '$referring_domain', 'utm_source'].sort());
    expect(Object.keys(click!.properties).sort()).toEqual([...COMMON].sort());
    expect(storageTouched).toEqual([]);
  });
});

it('both deployments hand on exactly one address to PostHog, the one the clients send to', () => {
  for (const file of ['vercel.json', 'site/vercel.json'])
    expect((JSON.parse(root(file)) as { rewrites: unknown }).rewrites, file).toEqual([{ source: COUNTS_PATH, destination: 'https://eu.i.posthog.com/i/v0/e/' }]);
});

describe('what the player reads about it', () => {
  it('names every event and property in docs/privacy.md, and no other', () => {
    const page = root('docs/privacy.md');
    const counts = page.slice(page.indexOf('\n## Counts'));
    const names = new Set([...Object.entries({ ...EVENTS, ...SITE_EVENTS }).flatMap(([event, props]) => [event, ...props]), ...Object.values(SITE_EVENTS).flat(), ...GAME_COMMON, 'game_language', ...LINKED]);
    const written = new Set([...counts.matchAll(/`([$\w]+)`/g)].map((m) => m[1]!));
    expect([...names].filter((n) => !written.has(n))).toEqual([]);
    expect([...written].filter((n) => !names.has(n))).toEqual([]);
  });

  it('says in the setup and in Options that the counts go on whatever the answer', () => {
    const counts = {
      en: /Visits, play time, progress and features used are counted either way/,
      de: /Besuche, Spielzeit, Fortschritt und genutzte Funktionen werden so oder so gezählt/,
    };
    for (const lang of ['en', 'de'] as const) {
      const t = strings(lang);
      expect(t.ask.reports.text).toMatch(counts[lang]);
      expect(t.options.linksText).toMatch(counts[lang]);
      // "Don't allow" stops the reports and the speed summary, not everything.
      expect(t.ask.reports.entries[1]!.description).not.toMatch(/^(Nothing is|Es wird nichts)/);
    }
  });
});
