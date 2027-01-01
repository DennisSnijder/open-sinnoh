/** The service worker (public/sw.js) as a build writes it: what a page's navigation gets from the cache. The rest: tests/browser/pwa.spec.ts. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const ORIGIN = 'https://play.test';

/** The worker with this build's files, and what it answers a navigation with. */
function worker(urls: string[]) {
  const source = readFileSync(new URL('../../../public/sw.js', import.meta.url), 'utf8').replace('/*__BUILD__*/ null', JSON.stringify({ id: 'a', urls, demo: null, importers: {} }));
  const listeners: Record<string, (e: unknown) => void> = {};
  const self = { location: { origin: ORIGIN }, addEventListener: (type: string, f: (e: unknown) => void) => (listeners[type] = f) };
  const cache = { match: (url: string) => Promise.resolve(urls.includes(url) ? `cached ${url}` : undefined) };
  // The worker's own script, in a scope of its own.
  new Function('self', 'caches', 'fetch', source)(self, { open: () => Promise.resolve(cache) }, () => Promise.resolve('network'));
  return (path: string, method = 'GET', mode = 'navigate') => {
    let answer: unknown = 'not taken';
    listeners.fetch!({ request: { method, mode, url: ORIGIN + path }, respondWith: (a: unknown) => (answer = a), waitUntil: () => {} });
    return answer;
  };
}

it('opens the licences as the file they are, and any other address as the game', async () => {
  const open = worker(['/', '/third-party-notices.txt', '/assets/index-abc.js']);
  expect(await open('/third-party-notices.txt')).toBe('cached /third-party-notices.txt');
  expect(await open('/?replay')).toBe('cached /');
  expect(await open('/old/address')).toBe('cached /');
});

it('leaves the counts to the network', () => {
  expect(worker(['/'])('/counts', 'POST', 'cors')).toBe('not taken');
});
