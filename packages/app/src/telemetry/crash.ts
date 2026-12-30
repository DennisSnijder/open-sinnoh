/**
 * The crash screen: when an error stops the game (the loop threw, a watchdog fired) the player sees what
 * happened, can reload, and can copy a scrubbed report for the developer, with where to send it (links.ts). A chunk that did not load (a tab left
 * open across a deploy, a dropped connection) or graphics the browser took away get the "needs a reload"
 * screen instead (not an error: no danger, just Reload). OpenSinnoh's own screens, on the design system
 * (@opensinnoh/ui): one window over a scrim, full bleed on a phone. Works without a DSN: it only reads the
 * report text (index.ts `reportText`). With mods on it names them, and starts the game again without them (mods-on.ts).
 * The first crash wins; later ones only report.
 */
import { banner, button, h, snapPixels, titleTab } from '@opensinnoh/ui';
import { forgetChecked } from '../checked-import.ts';
import { isChunkError } from '../chunk.ts';
import { reopen } from '../leave-guard.ts';
import { unlessLeaving } from '../leaving.ts';
import { DISCORD, ISSUES, linkButton } from '../links.ts';
import { splashDone } from '../splash.ts';
import { modsLine, startWithoutMods } from '../mods-on.ts';
import { applyUpdate, onUpdateWaiting, waitingVersion } from '../platform.ts';
import { ImportIncompleteError } from '../store.ts';
import { S } from '../strings/index.ts';
import { findUpdateNeeds, updateNeeds } from '../update-roms.ts';
import { captureError, reportText, reportsSending } from './index.ts';
import './crash.css';

export interface CrashOptions {
  /** Shown as a quieter action beside Reload (the imported game's re-import), or omitted. */
  secondary?: { label: string; run(): void };
  /** Keeps the player's place; resolves true once it is kept for CONTINUE, which the screen then says. */
  keep?: () => Promise<boolean>;
  /** No game runs yet: nothing was played that could be lost. */
  atTitle?: boolean;
}

/** The field's WebGL context was lost and not given back. */
export class GraphicsLostError extends Error {}

/** `error`, or an error it wraps (`cause`), is one of `kind`: the renderer wraps what it could not load. */
function causedBy(error: unknown, kind: (e: unknown) => boolean): boolean {
  for (let e = error; e instanceof Error; e = e.cause) if (kind(e)) return true;
  return false;
}

let shown: HTMLElement | null = null;

/** Reports `err` as fatal and shows the crash screen (not while the page is leaving: leaving.ts). `where`: `loop`, `watchdog`, … */
export function crash(err: unknown, where: string, opts: CrashOptions = {}): void {
  unlessLeaving(() => show(err, where, opts));
}

function show(err: unknown, where: string, opts: CrashOptions): void {
  const error = err instanceof Error ? err : new Error(String(err));
  console.error(error);
  const report = captureError(error, where, { fatal: true });
  if (shown) return;
  const text = reportText(error, report);

  // A tab left open across a deploy asks the server for files of the old build, which are gone; a dropped connection
  // fails the same way, and WebKit never fetches a module again in the page once it failed (chunk.ts).
  const graphics = error instanceof GraphicsLostError;
  const updated = graphics || causedBy(error, isChunkError);
  if (!updated) forgetChecked();
  const head = titleTab(updated ? S.crash.updatedTitle : S.crash.title, { icon: updated ? 'reset' : 'warn', tone: updated ? 'system' : 'danger', id: 'crash-title' });
  // A file of the imported game is missing from the browser's storage: the next start finds that, and converts the kept ROM or asks for it.
  const damaged = causedBy(error, (e) => e instanceof ImportIncompleteError);
  const bodyText = (kept: boolean) => {
    const body = updated
      ? h('p', 'crash-text', graphics ? S.crash.graphicsText(kept) : S.crash.updatedText(kept))
      : damaged
        ? banner(S.crash.incompleteTitle, S.crash.incompleteText(kept))
        : banner(S.crash.stoppedTitle, opts.atTitle ? S.crash.stoppedAtTitle : S.crash.stoppedText(kept));
    body.id = 'crash-text';
    // The window is the alert; its error line is not announced a second time.
    body.removeAttribute('role');
    return body;
  };
  const body = bodyText(false);
  opts.keep?.().then(
    (kept) => kept && body.replaceWith(bodyText(true)),
    (e: Error) => console.error(`suspend: not kept (${e.message})`),
  );
  // A mod can break a script, a picture or a model: what it changed is the likeliest cause, and turning it off the way on.
  const withoutMods = updated ? null : startWithoutMods();
  const mods = withoutMods && h('p', 'crash-mods', modsLine(error));
  const sentNote = h('p', 'crash-note', reportsSending() ? S.crash.reportSent : S.crash.copyToTell);
  const pre = h('pre', 'crash-report', text);
  pre.tabIndex = 0;
  const details = h('details', 'crash-details', h('summary', '', S.crash.showDetails), pre);

  const status = h('p', 'crash-status');
  status.setAttribute('role', 'status');
  const copy = button(S.crash.copyDetails, {
    icon: 'copy',
    onClick: () =>
      void navigator.clipboard.writeText(text).then(
        () => (status.textContent = S.crash.copied),
        () => {
          // No clipboard (permissions, an old browser): show the text selected for a manual copy.
          details.open = true;
          getSelection()?.selectAllChildren(pre);
          status.textContent = S.crash.selectToCopy;
        },
      ),
  });
  copy.classList.add('crash-copy');
  const reload = button(S.crash.reload, { icon: 'reset', variant: 'primary', onClick: () => reopen() });
  reload.classList.add('crash-reload');
  const actions = h('div', 'crash-actions', reload);
  if (withoutMods) {
    const b = button(S.crash.withoutMods, { icon: 'mods', onClick: withoutMods });
    b.classList.add('crash-without-mods');
    actions.append(b);
  }
  if (opts.secondary) {
    const s = button(opts.secondary.label, { icon: 'import', onClick: () => opts.secondary!.run() });
    s.classList.add('crash-secondary');
    actions.append(s);
  }
  const tell = h('div', 'crash-actions crash-tell', copy, linkButton('Discord', DISCORD), linkButton('GitHub', ISSUES));
  const card = h('div', 'os-win crash-card os-enter', head, h('div', 'crash-body', body, mods, actions, sentNote, tell, status, details));
  const box = h('section', 'os os-screen crash', card);
  box.setAttribute('role', 'alertdialog');
  // Its keys are its own: the game's input would take Enter and Space from the buttons.
  box.addEventListener('keydown', (e) => e.stopPropagation());
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'crash-title');
  box.setAttribute('aria-describedby', 'crash-text');
  document.body.append(box);
  offerUpdate(reload);
  // A start that failed: the crash screen replaces the splash.
  splashDone();
  shown = box;
  reload.focus();
  snapPixels(box);
}

/**
 * A new version that waits may have the fix, and a plain reload starts the old one again: Reload becomes "Restart to update",
 * also when the version arrives while the screen is open. Not one that asks for a ROM: the title says that first (update-toast.ts).
 */
function offerUpdate(reload: HTMLButtonElement): void {
  onUpdateWaiting(() => {
    const offer = () => {
      if (updateNeeds().roms.length > 0 || !reload.isConnected) return;
      const update = button(S.update.restart, {
        icon: 'reset',
        variant: 'primary',
        onClick: () => {
          update.setAttribute('aria-disabled', 'true');
          applyUpdate().catch((e: Error) => {
            captureError(e, 'update');
            reopen();
          });
        },
      });
      update.classList.add('crash-reload');
      const focused = document.activeElement === reload;
      reload.closest('.crash-actions')!.before(h('p', 'crash-text crash-update', S.update.ready));
      reload.replaceWith(update);
      if (focused) update.focus();
    };
    findUpdateNeeds(waitingVersion()!).then(offer, offer);
  });
}
