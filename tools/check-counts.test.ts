import { afterEach, expect, it, vi } from 'vitest';
import { checkCounts } from './check-counts.ts';

afterEach(() => vi.unstubAllGlobals());

/** What the site answers by address; PostHog is never asked. */
function answers(site: (path: string) => Response) {
  const asked: { url: string; properties: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    asked.push({ url, properties: (JSON.parse(init.body as string) as { properties: Record<string, unknown> }).properties });
    const { host, pathname } = new URL(url);
    return Promise.resolve(host === 'eu.i.posthog.com' ? posthog() : site(pathname));
  });
  return asked;
}
const posthog = () => new Response('{"status":"Ok"}');

it('passes a deployment that hands on /counts, with two events alike but for their way', async () => {
  const asked = answers((path) => (path === '/counts' ? posthog() : new Response('not found', { status: 404 })));
  expect((await checkCounts('https://play.example.test', 'r')).ok).toBe(true);
  const [proxy, direct] = asked.map(({ properties: { via, ...rest } }) => [via, rest]);
  expect([proxy![0], direct![0]]).toEqual(['proxy', 'direct']);
  expect(proxy![1]).toEqual(direct![1]);
});

it('fails one without the rewrite, and one that answers with its own page', async () => {
  for (const site of [() => new Response('not found', { status: 404 }), () => new Response('<!doctype html>')]) {
    answers(site);
    expect((await checkCounts('https://play.example.test', 'r')).ok).toBe(false);
  }
});
