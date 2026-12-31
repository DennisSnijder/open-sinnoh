import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from './platform.ts';
import { recoverStaleBuild, staleBuildStarted } from './stale-build.ts';

const KEY = 'opensinnoh:stale-build';

function memoryStorage(blocked = false) {
  const kept = new Map<string, string>();
  return {
    getItem: (k: string) => {
      if (blocked) throw new Error('blocked');
      return kept.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (blocked) throw new Error('blocked');
      kept.set(k, v);
    },
    removeItem: (k: string) => {
      if (blocked) throw new Error('blocked');
      kept.delete(k);
    },
    kept,
  };
}

/** A registered service worker whose waiting version is `waiting`; returns the reload spy. */
async function registered(waiting: ServiceWorker | null) {
  vi.stubEnv('PROD', true);
  const reload = vi.fn();
  vi.stubGlobal('location', { reload, search: '' });
  vi.stubGlobal('history', { state: null });
  vi.stubGlobal('document', { addEventListener: () => {} });
  const update = vi.fn(async () => {});
  vi.stubGlobal('navigator', {
    serviceWorker: { register: async () => ({ waiting, active: {}, installing: null, addEventListener: () => {}, removeEventListener: () => {}, update }) },
  });
  registerServiceWorker();
  await new Promise((r) => setTimeout(r, 0));
  return { reload, update };
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('a stale demo build', () => {
  it('lets a waiting version take over and reloads once', async () => {
    const worker = Object.assign(new EventTarget(), {
      state: 'installed' as ServiceWorkerState,
      postMessage(m: string) {
        expect(m).toBe('skip-waiting');
        worker.state = 'activated';
        worker.dispatchEvent(new Event('statechange'));
      },
    });
    const { reload } = await registered(worker as unknown as ServiceWorker);
    await expect(recoverStaleBuild()).resolves.toBe(true);
    expect(reload).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(KEY)).toBe('1');
  });

  it('reloads once when no new version is waiting', async () => {
    const { reload, update } = await registered(null);
    await expect(recoverStaleBuild()).resolves.toBe(true);
    expect(update).toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does not reload a second time in the same tab', async () => {
    const { reload } = await registered(null);
    await expect(recoverStaleBuild()).resolves.toBe(true);
    await expect(recoverStaleBuild()).resolves.toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('a start that succeeded lets a later stale build restart once more', async () => {
    const { reload } = await registered(null);
    await recoverStaleBuild();
    staleBuildStarted();
    await expect(recoverStaleBuild()).resolves.toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does not restart when sessionStorage is blocked', async () => {
    vi.stubGlobal('sessionStorage', memoryStorage(true));
    const { reload } = await registered(null);
    await expect(recoverStaleBuild()).resolves.toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
