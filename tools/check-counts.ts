/**
 * After a deployment went live: whether its `/counts` (vercel.json) reaches PostHog, with the visitor's address.
 *
 *   pnpm tsx tools/check-counts.ts https://play.opensinnoh.com https://opensinnoh.com
 *
 * It sends real events (`counts_check`), so only the project's owner runs it. For each site: one through `/counts` and one straight to
 * PostHog, alike in all that PostHog makes its daily code of a visitor from. The code also has the address the request
 * came from, so the two have one distinct id in PostHog when Vercel passes on the visitor's, and two when PostHog sees Vercel's own.
 */
import { setDefaultResultOrder } from 'node:dns';
import { pathToFileURL } from 'node:url';
import { COOKIELESS_ID, COUNTS_KEY, COUNTS_PATH } from '../packages/ui/src/counts.ts';

const POSTHOG = 'https://eu.i.posthog.com/i/v0/e/';
const USER_AGENT = 'OpenSinnoh-counts-check/1';

/** Checks one site; the lines to read, and whether all is well as far as can be told from here. */
export async function checkCounts(site: string, run: string): Promise<{ ok: boolean; lines: string[] }> {
  const { origin, host } = new URL(site);
  const send = (url: string, via: string) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
      body: JSON.stringify({
        api_key: COUNTS_KEY,
        event: 'counts_check',
        distinct_id: COOKIELESS_ID,
        properties: { run, via, $cookieless_mode: true, $process_person_profile: false, $host: host, $raw_user_agent: USER_AGENT, $timezone: 'UTC' },
      }),
    });
  const lines: string[] = [];
  const check = (name: string, good: boolean, saw: string) => (lines.push(`${good ? 'ok  ' : 'FAIL'} ${host}: ${name} (${saw})`), good);
  const answers = async (r: Response) => ({ ok: r.ok && /"status"\s*:\s*"?ok/i.test(await r.text()), saw: String(r.status) });
  const through = await answers(await send(origin + COUNTS_PATH, 'proxy'));
  const straight = await answers(await send(POSTHOG, 'direct'));
  const ok = [
    check(`${COUNTS_PATH} answers as PostHog does`, through.ok, through.saw),
    check('PostHog itself answers', straight.ok, straight.saw),
  ].every(Boolean);
  return { ok, lines };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const sites = process.argv.slice(2);
  if (!sites.length) throw new Error('usage: pnpm tsx tools/check-counts.ts <https://the game> <https://the site>');
  // Both requests over IPv4 where there is one: by IPv6 to one and IPv4 to the other the two would be different visitors.
  setDefaultResultOrder('ipv4first');
  const run = new Date().toISOString();
  for (const site of sites) {
    const { ok, lines } = await checkCounts(site, run);
    for (const line of lines) console.log(line);
    if (!ok) process.exitCode = 1;
  }
  console.log(`\nNow in PostHog: Activity, filter on the event counts_check and run = ${run}. For each $host there are two events, via = proxy and
via = direct. The same distinct id on both: the visitor's address gets through. Two different ones: Vercel's own address does,
and visitors are counted wrong. No events at all: cookieless tracking is off in the project's settings.`);
}
