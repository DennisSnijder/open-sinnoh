/**
 * One tab plays at a time: two on one save overwrite each other's, and an import in one takes the files away from under
 * the other. The page that starts the imported game (or shows the ROM page) holds a Web Lock for as long as it lives; the
 * browser frees it when the page closes, reloads or crashes. Another page that finds it held shows a plain screen first,
 * whose Play here takes the lock over, whatever state the other page is in; that one writes the
 * player's place, reloads and shows the screen itself.
 */
import { button, h, snapPixels, titleTab } from '@opensinnoh/ui';
import { reopen } from './leave-guard.ts';
import { S } from './strings/index.ts';
import { suspendOn } from './suspend.ts';
// The same window as the crash screen's, and the pad finds it as one (pad-nav.ts).
import './telemetry/crash.css';

const LOCK = 'opensinnoh:play';
/** A reload can start the new page before the old one has let go: the lock is waited for this long. */
const RELOAD_MS = 1000;

/** What the running game does before its page gives way (game-view.ts), and how long the page waits for it. */
let handOver: () => Promise<void> = async () => {};
const HAND_OVER_MS = 2000;
export const beforeTaken = (run: () => Promise<void>): void => void (handOver = run);

/** Another page took the lock: this one keeps the player's place and opens again, onto the screen that says so. */
function taken(): void {
  void Promise.race([handOver().catch((e: Error) => console.error(`the place was not handed over: ${e.message}`)), new Promise((r) => setTimeout(r, HAND_OVER_MS))]).then(() => reopen());
}

/** Asks for the lock; true once this page holds it. It holds it until it goes, or until another page takes it over (`lost`). */
function ask(options: LockOptions, lost: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    let held = false;
    navigator.locks
      .request(LOCK, options, () => {
        held = true;
        resolve(true);
        return new Promise<never>(() => {});
      })
      .catch((e: Error) => {
        if (held) return lost();
        if (e.name === 'AbortError') return resolve(false);
        // The browser has locks but refuses them here (blocked storage): nothing to share a save with.
        console.warn(`the tab lock is not available: ${e.message}`);
        resolve(true);
      });
  });
}

/** Whether this page may start: it holds the lock now, or the browser has none (then nothing can be known about other tabs). */
export async function holdGame(lost: () => void = taken): Promise<boolean> {
  if (!navigator.locks) return true;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), RELOAD_MS);
  const held = await ask({ signal: stop.signal }, lost);
  clearTimeout(timer);
  return held;
}

/** Takes the lock from the page that holds it. */
export const takeGame = (lost: () => void = taken): Promise<boolean> => ask({ steal: true }, lost);

/** "OpenSinnoh is already open", over the splash; resolves once the player chose to play here and this page holds the lock. */
export function showOtherTab(): Promise<void> {
  return new Promise((resolve) => {
    const play = button(S.otherTab.play, {
      variant: 'primary',
      onClick: () =>
        void takeGame().then(() => {
          box.remove();
          resolve();
        }),
    });
    const text = h('p', 'crash-text', S.otherTab.text(suspendOn()));
    text.id = 'other-tab-text';
    const head = titleTab(S.otherTab.title, { tone: 'system', id: 'other-tab-title' });
    const box = h('section', 'os os-screen crash other-tab', h('div', 'os-win crash-card os-enter', head, h('div', 'crash-body', text, h('div', 'crash-actions', play))));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'other-tab-title');
    box.setAttribute('aria-describedby', 'other-tab-text');
    document.body.append(box);
    play.focus();
    snapPixels(box);
  });
}
