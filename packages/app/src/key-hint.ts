/**
 * A key named to a new player who waits without it: one sentence in the toasts' place, shown only while the keyboard is
 * in use (never by touch or on a pad) once the player has waited `after` ticks, and gone as soon as the key is used.
 * The intro's first message names A (title/new-game-flow.ts), the first minutes in the field say how to walk
 * (ui/index.ts), and an empty naming screen that the keyboard types on it; every other key is in Options › Controls.
 * `messageHint`: the ROM's messages name the DS's buttons, so once such a message closes its button's name here is said.
 */
import type { AppView } from '@opensinnoh/contracts';
import type { Button, Id } from '@opensinnoh/core';
import { toast } from '@opensinnoh/ui';
import type { Device } from './controls.ts';
import { controls } from './input.ts';
import { S } from './strings/index.ts';

/** The toast's four frames out (os.css). */
const OUT_MS = 4 * (1000 / 30);

/** How long an empty naming screen waits before it says so (ticks: two seconds). */
export const TYPE_AFTER = 60;

/** Set once a name was typed: the player knows, for as long as the page lives. */
let typed = false;
export const nameTyped = (): void => void (typed = true);

/** The naming screen's sentence while it has no letter and none was ever typed, or null. */
export const typeHint = (view: AppView | null): string | null => (!typed && view?.app === 'naming' && view.text === '' ? S.game.typeHint : null);

/** What the ROM's messages say a DS button does. */
type Named = 'run' | 'menu' | 'evolution' | 'registered' | 'gear';
const DS_BUTTON: Record<Named, Button> = { run: 'b', menu: 'x', evolution: 'b', registered: 'y', gear: 'b' };
/** Platinum's messages that name a button, up to the Cycle Shop's and Route 209's. */
const NAMED_IN: Record<string, Named> = {
  TwinleafTownPlayerHouse2F_Text_XButtonOpensMenu: 'menu',
  TwinleafTownRivalHouse2F_Text_PCAdventureRules: 'menu',
  SandgemTownCounterpartHouse2F_Text_PlayerCheckedPCScreen: 'menu',
  SandgemTownLab_Text_AdventureRuleNo1: 'menu',
  TwinleafTownPlayerHouse1F_Text_LetMeReadTheInstructions: 'run',
  TwinleafTownPlayerHouse1F_Text_IllReadTheInstructions: 'run',
  Route203_Text_TrainerTipsEvolveCanBeStopped: 'evolution',
  Route209_Text_TrainerTipsRegisterKeyItems: 'registered',
  CycleShop_Text_IllReadOperatingManual: 'gear',
  CycleShop_Text_ManualOnLatestBicycle: 'gear',
};

/**
 * What a message just read means on the device in use, or null: it names no button, or the button it names is the right
 * one here (the touch screen's and most pads' B is B). With auto-run B walks, whatever the message says. The keyboard's
 * menu key is START's, Enter, the one every other screen of ours names.
 */
export function messageHint(text: Id, o: { device: Device; name: (b: Button) => string | null; autoRun: boolean }): { about: Named; words: string } | null {
  const about = NAMED_IN[text.slice(text.indexOf(':') + 1)];
  if (!about) return null;
  const ds = DS_BUTTON[about];
  const key = (about === 'menu' && o.device === 'keys' ? o.name('start') : null) ?? o.name(ds);
  if (key === null) return null;
  if (about === 'run' && o.autoRun) return { about, words: S.game.buttonIs.autoRun(key) };
  return key === ds.toUpperCase() ? null : { about, words: S.game.buttonIs[about](key) };
}

export class KeyHint {
  private shown: HTMLElement | null = null;
  private waited = 0;

  constructor(
    private readonly slot: HTMLElement,
    private readonly after: number,
  ) {}

  /** One tick: the sentence while the player waits without the key, or null (it was used, or is not asked for now). */
  tick(text: string | null): void {
    if (text === null || controls.device !== 'keys') {
      this.waited = 0;
      const old = this.shown;
      this.shown = null;
      old?.classList.replace('in', 'out');
      if (old) setTimeout(() => old.remove(), OUT_MS);
      return;
    }
    // Another toast in the slot goes first; one that took this one's place gives it back.
    if (++this.waited < this.after || this.slot.firstElementChild) return;
    this.slot.append((this.shown = toast(text, false)));
  }
}
