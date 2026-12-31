import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyUpdate, formatBytes, importSpaceProblem, lookForWaitingUpdate, MIN_FREE_BYTES, registerServiceWorker, storageLine, UPDATE_EVERY_MS } from './platform.ts';
import { setLanguage } from './strings/all.ts';

const MB = 1024 * 1024;

afterEach(() => {
  vi.unstubAllGlobals();
  setLanguage('en');
});

const browser = (usage: number, quota: number) => vi.stubGlobal('navigator', { storage: { estimate: async () => ({ usage, quota }) } });

it("writes sizes as the page's language does", () => {
  const sizes = () => [3 * 1024, 1.5 * MB, 2 * 1024 * MB].map(formatBytes);
  expect(sizes()).toEqual(['3 KB', '1.5 MB', '2.00 GB']);
  setLanguage('fr');
  expect(sizes()).toEqual(['3 Ko', '1,5 Mo', '2,00 Go']);
  setLanguage('de');
  expect(sizes()).toEqual(['3 KB', '1,5 MB', '2,00 GB']);
});

describe('the space check before an import', () => {
  it('refuses under the threshold, counting the space a replaced import gives back', async () => {
    browser(900 * MB, 1000 * MB);
    expect(await importSpaceProblem()).toMatch(/needs about 250 MB free and this browser has 100\.0 MB/);
    expect(await importSpaceProblem(150 * MB)).toBeNull();
    browser(1000 * MB, 1000 * MB);
    expect(await importSpaceProblem()).toMatch(/has 0 KB/);
  });

  it('allows exactly the threshold, and any size where the browser cannot tell', async () => {
    browser(0, MIN_FREE_BYTES);
    expect(await importSpaceProblem()).toBeNull();
    vi.stubGlobal('navigator', { storage: {} });
    expect(await importSpaceProblem()).toBeNull();
  });
});

describe('the storage line in Options › Data', () => {
  it('says whether the browser keeps the data', () => {
    expect(storageLine({ persistent: true, usage: 120 * MB, quota: 4096 * MB })).toBe('The browser keeps your game.\n120.0 MB of 4.00 GB used.');
    expect(storageLine({ persistent: false, usage: 120 * MB, quota: 4096 * MB })).toMatch(/may clear this when space\nis low\. KEEP DATA asks it not to/);
    expect(storageLine({ persistent: null, usage: 0, quota: 0 })).toMatch(/cannot promise to keep\nyour data\. Export your save/);
  });
});

describe('looking for a new version', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('happens every few hours in a page that stays in view, not in one that is hidden', async () => {
    vi.useFakeTimers();
    vi.stubEnv('PROD', true);
    const update = vi.fn(async () => {});
    const page = { addEventListener: () => {}, visibilityState: 'visible' };
    vi.stubGlobal('document', page);
    vi.stubGlobal('navigator', { serviceWorker: { register: async () => ({ waiting: null, active: {}, addEventListener: () => {}, update }) } });
    registerServiceWorker();
    await vi.advanceTimersByTimeAsync(UPDATE_EVERY_MS * 2);
    expect(update).toHaveBeenCalledTimes(2);
    page.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(UPDATE_EVERY_MS);
    expect(update).toHaveBeenCalledTimes(2);
  });
});

describe('Restart to update', () => {
  afterEach(() => vi.unstubAllEnvs());

  /** A registered service worker whose waiting version is `waiting`; returns the reload spy. */
  async function registered(waiting: ServiceWorker | null) {
    vi.stubEnv('PROD', true);
    const reload = vi.fn();
    vi.stubGlobal('location', { reload, search: '' });
    vi.stubGlobal('history', { state: null });
    vi.stubGlobal('document', { addEventListener: () => {} });
    vi.stubGlobal('navigator', { serviceWorker: { register: async () => ({ waiting, active: {}, addEventListener: () => {} }) } });
    registerServiceWorker();
    await new Promise((r) => setTimeout(r, 0));
    return reload;
  }

  it('lets the waiting version take over, then reloads', async () => {
    const worker = Object.assign(new EventTarget(), {
      state: 'installed' as ServiceWorkerState,
      postMessage(m: string) {
        expect(m).toBe('skip-waiting');
        worker.state = 'activated';
        worker.dispatchEvent(new Event('statechange'));
      },
    });
    const reload = await registered(worker as unknown as ServiceWorker);
    await applyUpdate();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads when the update has taken over already (a second click, a restart in another tab)', async () => {
    const reload = await registered(null);
    await applyUpdate();
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('looking for a waiting version', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is true at once when one already waits', async () => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('document', { addEventListener: () => {} });
    vi.stubGlobal('navigator', { serviceWorker: { register: async () => ({ waiting: {}, active: {}, installing: null, addEventListener: () => {}, removeEventListener: () => {}, update: async () => {} }) } });
    registerServiceWorker();
    await new Promise((r) => setTimeout(r, 0));
    await expect(lookForWaitingUpdate()).resolves.toBe(true);
  });

  it('is false when the check finds none', async () => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('document', { addEventListener: () => {} });
    const update = vi.fn(async () => {});
    vi.stubGlobal('navigator', { serviceWorker: { register: async () => ({ waiting: null, active: {}, installing: null, addEventListener: () => {}, removeEventListener: () => {}, update }) } });
    registerServiceWorker();
    await new Promise((r) => setTimeout(r, 0));
    await expect(lookForWaitingUpdate()).resolves.toBe(false);
    expect(update).toHaveBeenCalledOnce();
  });

  it('waits for a version that is still installing', async () => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('document', { addEventListener: () => {} });
    const installing = Object.assign(new EventTarget(), { state: 'installing' as ServiceWorkerState });
    const reg = {
      waiting: null as ServiceWorker | null,
      active: {},
      installing: installing as unknown as ServiceWorker,
      addEventListener: () => {},
      removeEventListener: () => {},
      update: async () => {},
    };
    vi.stubGlobal('navigator', { serviceWorker: { register: async () => reg } });
    registerServiceWorker();
    await new Promise((r) => setTimeout(r, 0));
    const found = lookForWaitingUpdate();
    installing.state = 'installed';
    reg.waiting = installing as unknown as ServiceWorker;
    installing.dispatchEvent(new Event('statechange'));
    await expect(found).resolves.toBe(true);
  });
});
