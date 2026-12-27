/**
 * "Restart to update": a new version of OpenSinnoh has installed and waits (platform.ts). It is offered at the
 * title and on the ROM page, never in the middle of play (the game keeps running the version it started with);
 * in the game Options › Data has the same action. An OpenSinnoh toast on the design system, with one action. It says
 * when the new version needs a ROM again, or converts the game again by itself (update-roms.ts). The player can put it away: it is back the next time the page
 * opens, and Options › Data keeps the action.
 */
import { button, h, icon, iconButton, snapPixels } from '@opensinnoh/ui';
import { applyUpdate, onUpdateWaiting, waitingVersion } from './platform.ts';
import { S } from './strings/index.ts';
import { captureError } from './telemetry/index.ts';
import { findUpdateNeeds, updateNeeds } from './update-roms.ts';
import './update-toast.css';

let waiting = false;
let playing = false;
let dismissed = false;
let toast: HTMLElement | null = null;

function show(): void {
  if (toast) return;
  const restart = button(S.update.restart, {
    variant: 'primary',
    onClick: () => {
      restart.setAttribute('aria-disabled', 'true');
      applyUpdate().catch((e: Error) => {
        captureError(e, 'update');
        restart.removeAttribute('aria-disabled');
        message.textContent = S.update.failed(e.message);
      });
    },
  });
  const { roms, converts } = updateNeeds();
  const message = h('span', '', S.update.ready);
  const why = (converts || roms.length > 0) && h('p', 'update-why', converts ? S.update.converts(roms) : S.update.needsRom(roms));
  const dismiss = iconButton('close', S.page.dismiss, {
    onClick: () => {
      dismissed = true;
      sync();
    },
  });
  const slot = h('div', 'update-slot os', h('div', 'os-win os-toast update-toast in', icon('reset'), message, why, restart, dismiss));
  slot.id = 'update-toast';
  slot.setAttribute('role', 'status');
  // Enter and Space press the button they are on, not the title's START.
  slot.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  });
  document.body.append(slot);
  toast = slot;
  void document.fonts.ready.then(() => snapPixels(slot));
}

function sync(): void {
  if (waiting && !playing && !dismissed) show();
  else if (toast) {
    toast.remove();
    toast = null;
  }
}

/** Starts watching for a waiting version. */
export function watchForUpdate(): void {
  onUpdateWaiting(() => {
    const show = () => {
      waiting = true;
      sync();
    };
    // Not knowing about the ROM must not hide the update.
    findUpdateNeeds(waitingVersion()!)
      .catch((e: Error) => console.warn(`could not tell whether the update needs a ROM: ${e.message}`))
      .then(show, show);
  });
}

/** The kept ROM was deleted: a version that waits needs the file after all, and says so. */
export async function updateNeedsChanged(): Promise<void> {
  const next = waitingVersion();
  if (!next) return;
  await findUpdateNeeds(next);
  toast?.remove();
  toast = null;
  sync();
}

/** The game is being played (no toast now) or is at the title or the ROM page (the toast may show). */
export function setPlaying(on: boolean): void {
  playing = on;
  sync();
}
