/** Where players find the developer: the invite and the repository that the site and the README link to. */
import { h, icon, type IconName } from '@opensinnoh/ui';

export const DISCORD = 'https://discord.gg/DHKCWq9WkF';
export const ISSUES = 'https://github.com/DennisSnijder/open-sinnoh/issues';

/** A link that looks and measures like the buttons beside it; it opens beside the game, which goes on. */
export function linkButton(text: string, url: string, glyph?: IconName): HTMLAnchorElement {
  const a = h('a', 'os-btn', glyph ? icon(glyph) : null, text);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

/** Opens `url` in a new tab; false when the browser refuses (a press on a gamepad may not open one). */
export function openPage(url: string): boolean {
  const page = window.open(url, '_blank');
  if (page) page.opener = null;
  return page !== null;
}
