/**
 * Anonymous visit counting for opensinnoh.com (docs/decisions.md): the page view, the links that matter and the video,
 * sent as the game sends its own (@opensinnoh/ui/counts: PostHog EU in cookieless mode through our own address, nothing
 * stored, nothing under Do Not Track or Global Privacy Control). docs/privacy.md names every event and property. Only on
 * opensinnoh.com itself; the browser spec opts in with `window.openSinnohTestAnalytics`.
 */
import { commonProps, pageView, sendCount } from '@opensinnoh/ui/counts';

const HOSTS = ['opensinnoh.com', 'www.opensinnoh.com'];

/** Every event and what it carries besides the common properties. */
export const EVENTS = {
  $pageview: ['$current_url', '$pathname', '$referring_domain', 'utm_source', 'utm_campaign'],
  play_now_click: [],
  discord_click: [],
  github_click: [],
  video_play: [],
} as const satisfies Record<string, readonly string[]>;
type LandingEvent = keyof typeof EVENTS;

/** The links that are counted, by where they go. */
const LINKS: Readonly<Record<string, LandingEvent>> = { 'play.opensinnoh.com': 'play_now_click', 'discord.gg': 'discord_click', 'github.com': 'github_click' };

export function track(event: LandingEvent): void {
  if (!HOSTS.includes(location.hostname) && (window as { openSinnohTestAnalytics?: boolean }).openSinnohTestAnalytics !== true) return;
  sendCount(event, { ...(event === '$pageview' ? pageView() : {}), ...commonProps('landing', import.meta.env.VITE_OPENSINNOH_RELEASE.slice(0, 7)) });
}

/** The page view, a click on any Play, Discord or GitHub link, and the first time the visitor starts the montage (it also starts by itself, which is not counted). */
export function installAnalytics(video: HTMLVideoElement, toggle: HTMLElement): void {
  track('$pageview');
  document.addEventListener('click', (e) => {
    const event = LINKS[(e.target as Element).closest<HTMLAnchorElement>('a[href]')?.hostname ?? ''];
    if (event) track(event);
  });
  const started = () => {
    // The button's own handler ran first (main.ts): it plays now, or it was paused.
    if (video.paused) return;
    toggle.removeEventListener('click', started);
    track('video_play');
  };
  toggle.addEventListener('click', started);
}
