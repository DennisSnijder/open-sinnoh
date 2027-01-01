/**
 * Anonymous counting, what the game and opensinnoh.com share (docs/decisions.md "Anonymous analytics"): PostHog EU in its
 * cookieless mode, one `fetch` per event and no SDK. The events are each one's own (packages/app/src/telemetry/analytics.ts,
 * site/src/analytics.ts); docs/privacy.md names every event and property.
 *
 * An event goes to our own address, which vercel.json hands on to PostHog (`https://eu.i.posthog.com/i/v0/e/`); a dev or
 * test server has nothing there. An event that fails is dropped. Nothing is stored in the browser and no id is ours, but for a
 * player of the game who allowed their visits to be linked (`Link`, packages/app/src/telemetry/link.ts); the site has no such thing.
 */

export const COUNTS_PATH = '/counts';
/** The project's public key. */
export const COUNTS_KEY = 'phc_nt86bScPDMTWrGxzRg6TirzTKa6CHprPKNnU2sCo4Yqt';
/** PostHog's distinct id for cookieless events. */
export const COOKIELESS_ID = '$posthog_cookieless';

export type CountValue = string | number | boolean;
export type CountProps = Record<string, CountValue | undefined>;

export type DeviceClass = 'phone' | 'tablet' | 'desktop';
export const deviceClass = (coarse: boolean, screenMin: number): DeviceClass => (!coarse ? 'desktop' : screenMin < 600 ? 'phone' : 'tablet');
export const viewportClass = (width: number): 'small' | 'medium' | 'large' => (width < 600 ? 'small' : width < 1200 ? 'medium' : 'large');

/** The browsers by what they say of themselves, in PostHog's names. Many also name the one they are made of, so the order counts. */
const BROWSERS: [string, RegExp][] = [
  ['Samsung Internet', /SamsungBrowser\/(\d+)/],
  ['Microsoft Edge', /Edg(?:A|iOS)?\/(\d+)/],
  ['Opera', /OP[RTX]\/(\d+)/],
  ['Firefox iOS', /FxiOS\/(\d+)/],
  ['Chrome iOS', /CriOS\/(\d+)/],
  ['Firefox', /Firefox\/(\d+)/],
  ['Chrome', /Chrome\/(\d+)/],
  ['Mobile Safari', /Version\/(\d+)\S* Mobile\S* Safari/],
  ['Safari', /Version\/(\d+)\S* Safari/],
  // A page on the home screen, or inside another app: it gives no version.
  ['Mobile Safari', /iP(?:hone|ad|od).*AppleWebKit()/],
];
const SYSTEMS: [string, RegExp][] = [
  ['iOS', /iPhone|iPad|iPod/],
  ['Android', /Android/],
  ['Chrome OS', /CrOS/],
  ['Windows', /Windows/],
  ['Mac OS X', /Macintosh/],
  ['Linux', /Linux/],
];

/** The browser, its major version and the system; what the table does not know is left out. An iPad says it is a Mac: `touchPoints` tells. */
export function browserProps(userAgent: string, touchPoints: number): CountProps {
  const [browser, version] = BROWSERS.map(([name, re]) => [name, re.exec(userAgent)?.[1]] as const).find(([, v]) => v !== undefined) ?? [];
  const os = SYSTEMS.find(([, re]) => re.test(userAgent))?.[0];
  return { $browser: browser, $browser_version: version ? Number(version) : undefined, $os: os === 'Mac OS X' && touchPoints > 1 ? 'iOS' : os };
}

/** A campaign's name in a link of ours; anything longer or stranger is not one. */
const CAMPAIGN = /^[\w.-]{1,40}$/;

/** Where a visit comes from: the referring site's host (`$direct`, PostHog's word, when there is none or it is our own page) and a link's campaign. */
export function whereFrom(referrer: string, page: { host: string; search: string }): CountProps {
  const host = /^[\w-]+:\/\/([^/]+)/.exec(referrer)?.[1];
  const query = new URLSearchParams(page.search);
  const campaign = (name: string) => [query.get(name) ?? ''].find((v) => CAMPAIGN.test(v));
  return { $referring_domain: host && host !== page.host ? host : '$direct', utm_source: campaign('utm_source'), utm_campaign: campaign('utm_campaign') };
}

/** A page view's own properties: the address without what follows a `?`, and where the visit comes from. */
export const pageView = (): CountProps => ({ $current_url: location.origin + location.pathname, $pathname: location.pathname, ...whereFrom(document.referrer, location) });

/** Do Not Track or Global Privacy Control is on: nothing is sent. */
export function privacySignal(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  const dnt = nav.doNotTrack ?? (globalThis as { doNotTrack?: string }).doNotTrack ?? nav.msDoNotTrack;
  return dnt === '1' || dnt === 'yes' || nav.globalPrivacyControl === true;
}

/** What every event carries. */
export const commonProps = (site: 'game' | 'landing', version: string): CountProps => ({
  site,
  version,
  device: deviceClass(matchMedia('(pointer: coarse)').matches, Math.min(screen.width, screen.height)),
  viewport: viewportClass(innerWidth),
  ...browserProps(navigator.userAgent, navigator.maxTouchPoints),
  $process_person_profile: false,
  $host: location.host,
  $timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
});

/** A player who allowed it is told apart by a random number of ours, and this visit by another (a UUIDv7: PostHog leaves any other session out). */
export interface Link {
  id: string;
  session: string;
}

/**
 * PostHog's cookieless mode: its server makes the day's code of a visitor from the user agent, `$host`, `$timezone`, the IP address
 * and a salt it throws away, and drops the first and the address.
 */
const cookieless = (): CountProps => ({ $cookieless_mode: true, $raw_user_agent: navigator.userAgent });
/** Outside that mode PostHog keeps an address, and looks up its place: it is given one that is nobody's, and told not to look. */
const linked = (session: string): CountProps => ({ $session_id: session, $ip: '0.0.0.0', $geoip_disable: true });

/** Sends one event as PostHog's capture API takes it, or nothing (Do Not Track, Global Privacy Control, offline). Never throws, never retries. */
export function sendCount(event: string, properties: CountProps, link?: Link): void {
  if (privacySignal() || !navigator.onLine) return;
  const body = JSON.stringify({ api_key: COUNTS_KEY, event, distinct_id: link?.id ?? COOKIELESS_ID, properties: { ...properties, ...(link ? linked(link.session) : cookieless()) } });
  // The proxy hands on every header it gets: no cookie and no address of the page.
  fetch(COUNTS_PATH, { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => {
    // Offline or blocked: dropped.
  });
}
