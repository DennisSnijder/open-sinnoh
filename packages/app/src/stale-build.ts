/**
 * A start that asked for the demo of a replaced build (pack-source.ts `staticSource`): the service worker may still
 * be serving that build, so a plain reload repeats the 404 (OPEN-SINNOH-J). One automatic restart into a waiting
 * version, remembered in sessionStorage so it never loops; a second failure is the crash screen.
 */
import { reopen } from './leave-guard.ts';
import { applyUpdate, lookForWaitingUpdate, serviceWorkerReady } from './platform.ts';

/** sessionStorage: this tab already restarted once for a stale demo build. */
const KEY = 'opensinnoh:stale-build';

/** True when this tab already tried the automatic restart, or cannot remember that it did. */
function alreadyTried(): boolean {
  try {
    return sessionStorage.getItem(KEY) !== null;
  } catch {
    return true;
  }
}

function rememberTry(): boolean {
  try {
    sessionStorage.setItem(KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/** The demo of this build loaded: a later stale folder in this tab may restart once more. */
export function staleBuildStarted(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Blocked storage: the next start has no automatic restart either.
  }
}

/**
 * Restarts once into the latest build. True when a reload is under way; false when this tab already tried, storage
 * is blocked, or the restart failed, and the crash screen should show.
 */
export async function recoverStaleBuild(): Promise<boolean> {
  if (alreadyTried() || !rememberTry()) return false;
  try {
    await serviceWorkerReady();
    if (await lookForWaitingUpdate()) await applyUpdate();
    else reopen();
    return true;
  } catch (e) {
    console.error(`could not restart into the latest build: ${(e as Error).message}`);
    return false;
  }
}
