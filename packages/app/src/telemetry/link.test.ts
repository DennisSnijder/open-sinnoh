import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COOKIELESS_ID } from '@opensinnoh/ui/counts';
import { allowLinks, initAnalytics, track } from './analytics.ts';
import { LINK_KEY, linkId, newSession, uuid } from './link.ts';
import { REPORTS_KEY } from './settings.ts';

const V4 = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;
const V7 = /^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

let stored: Map<string, string>;
let bodies: string[];
const sent = () => bodies.map((b) => JSON.parse(b) as { event: string; distinct_id: string; properties: Record<string, unknown> });
/** The page opens (again). */
const open = () => initAnalytics({ enabled: true, version: 'abc1234' });

function page(nav: { doNotTrack?: string; globalPrivacyControl?: boolean } = {}): void {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0', maxTouchPoints: 0, onLine: true, ...nav });
  vi.stubGlobal('location', { host: 'play.opensinnoh.com' });
  vi.stubGlobal('screen', { width: 1920, height: 1080 });
  vi.stubGlobal('innerWidth', 1920);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
    removeItem: (k: string) => void stored.delete(k),
  });
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    bodies.push(init.body as string);
    return Promise.resolve(new Response(''));
  });
}

beforeEach(() => {
  stored = new Map();
  bodies = [];
  page();
  open();
});
afterEach(() => {
  vi.unstubAllGlobals();
  initAnalytics({ enabled: false, version: 'dev' });
});

describe('linked visits', () => {
  it('are off for a player who said yes to error reports before this was asked: cookieless, and nothing stored', () => {
    stored.set(REPORTS_KEY, 'true');
    open();
    track('app_open');
    expect(linkId()).toBeNull();
    expect(sent()[0]).toMatchObject({ distinct_id: COOKIELESS_ID, properties: { $cookieless_mode: true, linked: false } });
    expect([...stored]).toEqual([[REPORTS_KEY, 'true']]);
  });

  it('start at a yes with one event under a new random number; the visit itself ends as it began', () => {
    track('rom_page_view');
    expect(allowLinks(true)).toBeNull();
    const id = linkId()!;
    expect(id).toMatch(V4);
    expect(allowLinks(true)).toBeNull(); // the same word again changes nothing
    expect(linkId()).toBe(id);
    track('game_new', { first: true });
    expect(sent().map((e) => [e.event, e.distinct_id, e.properties.linked])).toEqual([
      ['rom_page_view', COOKIELESS_ID, false],
      ['visits_linked', id, true],
      ['game_new', COOKIELESS_ID, false],
    ]);
  });

  it('carry the number from the next opening on, no address, no profile, and a session of their own', () => {
    allowLinks(true);
    open();
    track('app_open');
    track('game_continue');
    open();
    track('app_open');
    const [, first, second, later] = sent();
    for (const e of [first!, second!, later!]) {
      expect(e.distinct_id).toBe(linkId());
      expect(e.properties).toMatchObject({ linked: true, $process_person_profile: false, $ip: '0.0.0.0', $geoip_disable: true });
      expect(e.properties.$session_id).toMatch(V7);
      for (const cookieless of ['$cookieless_mode', '$raw_user_agent']) expect(e.properties).not.toHaveProperty(cookieless);
    }
    expect(second!.properties.$session_id).toBe(first!.properties.$session_id);
    expect(later!.properties.$session_id).not.toBe(first!.properties.$session_id);
    // The session is in memory only.
    expect([...stored.keys()]).toEqual([LINK_KEY]);
  });

  it('end at once when turned off, which deletes the number; turned on again they get another', () => {
    allowLinks(true);
    const id = linkId();
    open();
    allowLinks(false);
    expect(stored.size).toBe(0);
    track('app_open');
    expect(sent().at(-1)).toMatchObject({ distinct_id: COOKIELESS_ID, properties: { $cookieless_mode: true, linked: false } });
    allowLinks(true);
    expect(linkId()).toMatch(V4);
    expect(linkId()).not.toBe(id);
  });

  it('send nothing with Do Not Track or Global Privacy Control on, whatever the answer', () => {
    for (const nav of [{ doNotTrack: '1' }, { globalPrivacyControl: true }]) {
      page(nav);
      allowLinks(true);
      open();
      track('app_open');
      allowLinks(false);
    }
    expect(bodies).toEqual([]);
  });

  it('stay off where storage refuses, and say so', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('denied'); } });
    expect(allowLinks(true)).toBe('denied');
    expect(bodies).toEqual([]);
  });
});

it('a session is a UUIDv7 of its first event, over after half an hour of nothing or a day', () => {
  const at = 1_767_225_600_000;
  expect(parseInt(uuid(at).replace('-', '').slice(0, 12), 16)).toBe(at);
  const session = newSession();
  const first = session(at);
  expect(session(at + 29 * 60_000)).toBe(first);
  const second = session(at + 61 * 60_000);
  expect(second).not.toBe(first);
  // Played on without a break for a day.
  let last = second;
  const seen = new Set([second]);
  for (let m = 61; m < 61 + 25 * 60; m += 20) seen.add((last = session(at + m * 60_000)));
  expect(seen.size).toBe(2);
  expect(last).not.toBe(second);
});
