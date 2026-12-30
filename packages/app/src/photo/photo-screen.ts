/**
 * Photo mode's screen: the field fills the page, and a small window under it has the look, the camera's reset and the
 * photo. Dragging the picture (or the arrow keys, or a gamepad's sticks) moves the camera (packages/render/src/photo.ts
 * keeps it where the world was built to be seen). Loaded when it opens; game-view.ts holds the world still behind it.
 */
import type { PhotoMode, PhotoView } from '@opensinnoh/render';
import { banner, button, cycle, h, iconButton, showToast, snapPixels, titleTab, uid } from '@opensinnoh/ui';
import { controls, currentPad } from '../input.ts';
import { S } from '../strings/index.ts';
import { VISUAL_STYLES, type VisualStyle } from '../visuals.ts';
import { cameraStep, dragged, moved, padStep, pinched, type CameraMove } from './camera-moves.ts';
import './photo.css';

export interface PhotoDeps {
  /** The #game element. */
  root: HTMLElement;
  mode: PhotoMode;
  /** The look the picture starts with: the player's own. */
  look: VisualStyle;
  setLook(look: VisualStyle): void;
  /** Everything in the picture has loaded. */
  ready(): boolean;
  /** The picture as a PNG. */
  shoot(): Promise<Blob>;
  /** CSS px to a tile at zoom 1. */
  tile(): number;
  close(): void;
}

/** How long the line about the camera stays, ms. */
const HELP_MS = 6000;
/** A key held this long moves the camera on; before that it is one step. */
const HOLD_MS = 250;

export class PhotoScreen {
  private readonly el: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly toast = h('div', 'photo-toast');
  private readonly notes = h('div', 'photo-notes');
  private look: VisualStyle;
  /** What waits for the picture to have loaded. */
  private wanted: 'save' | 'share' | null = null;
  private readonly pointers = new Map<number, { x: number; y: number; move: boolean }>();
  private readonly keys = new Map<string, { move: CameraMove; since: number }>();
  private last = performance.now();

  constructor(private readonly deps: PhotoDeps) {
    this.look = deps.look;
    const title = uid('photo');
    const help = h('span', 'os-sr', S.photo.keys);
    help.id = uid('photo-help');
    this.stage = h('div', 'photo-stage');
    this.stage.tabIndex = 0;
    this.stage.setAttribute('role', 'application');
    this.stage.setAttribute('aria-label', S.photo.camera);
    this.stage.setAttribute('aria-describedby', help.id);
    this.toast.setAttribute('role', 'status');
    this.el = h('section', 'os os-screen photo', this.stage, help, this.toast, this.window(title));
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-labelledby', title);
    // A click beside the buttons, and in Safari one on a button, focuses the screen, not the page behind it.
    this.el.tabIndex = -1;
    deps.root.append(this.el);
    snapPixels(this.el);
    this.point();
    addEventListener('keydown', this.key, true);
    addEventListener('keyup', this.key, true);
    addEventListener('blur', this.release);
    this.el.querySelector<HTMLElement>('.primary')!.focus({ preventScroll: true });
    showToast(this.toast, controls.device === 'pad' ? S.photo.helpPad : controls.device === 'touch' ? S.photo.helpTouch : S.photo.helpMouse, { check: false, hold: HELP_MS });
  }

  /** Once a drawn frame: held keys and sticks move the camera, and a photo that waited for the picture is taken. */
  frame(): void {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    for (const { move, since } of this.keys.values()) if (now - since > HOLD_MS) this.move((v) => cameraStep(v, move, seconds));
    const pad = currentPad();
    if (pad?.mapping === 'standard') this.move((v) => padStep(v, pad, controls.bindings.deadZone / 100, seconds));
    if (this.wanted && this.deps.ready()) {
      const to = this.wanted;
      this.wanted = null;
      void this.take(to);
    }
  }

  remove(): void {
    removeEventListener('keydown', this.key, true);
    removeEventListener('keyup', this.key, true);
    removeEventListener('blur', this.release);
    this.el.remove();
  }

  private window(title: string): HTMLElement {
    const tab = titleTab(S.photo.title, { icon: 'camera', id: title });
    const reset = iconButton('reset', S.photo.reset, { onClick: () => (this.deps.mode.view = null) });
    const back = button(S.photo.back, { icon: 'back', onClick: () => this.deps.close() });
    back.dataset.padBack = '';
    const share = sharing() ? button(S.photo.share, { icon: 'export', onClick: () => (this.wanted = 'share') }) : null;
    const save = button(S.photo.save, { icon: 'camera', variant: 'primary', onClick: () => (this.wanted = 'save') });
    const row = h('div', 'photo-bar', h('div', 'photo-view', this.looks(), reset), h('div', 'photo-acts', back, share, save));
    return h('div', 'os-win photo-win os-enter', tab, this.notes, row);
  }

  private looks(): HTMLElement {
    const at = VISUAL_STYLES.indexOf(this.look);
    const label = h('span', 'photo-label os-px', S.photo.look);
    label.setAttribute('aria-hidden', 'true');
    return h('div', 'photo-look', label, cycle([...S.photo.looks], at, { label: S.photo.look, onStep: (d) => this.stepLook(d) }));
  }

  private stepLook(d: 1 | -1): void {
    this.look = VISUAL_STYLES[(VISUAL_STYLES.indexOf(this.look) + d + VISUAL_STYLES.length) % VISUAL_STYLES.length]!;
    this.deps.setLook(this.look);
    const old = this.el.querySelector('.photo-look')!;
    const focused = [...old.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
    const now = this.looks();
    old.replaceWith(now);
    if (focused >= 0) now.querySelectorAll('button')[focused]!.focus();
    snapPixels(now);
  }

  private move(to: (view: PhotoView) => PhotoView): void {
    const { mode } = this.deps;
    if (mode.view) mode.view = to(mode.view);
  }

  private async take(to: 'save' | 'share'): Promise<void> {
    this.notes.replaceChildren();
    try {
      const name = `opensinnoh-${stamp(new Date())}.png`;
      const file = new File([await this.deps.shoot()], name, { type: 'image/png' });
      if (to === 'share') await navigator.share({ files: [file] });
      else {
        const url = URL.createObjectURL(file);
        Object.assign(document.createElement('a'), { href: url, download: name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast(this.toast, S.photo.saved);
      }
    } catch (e) {
      // The share sheet closed without a choice.
      if ((e as Error).name === 'AbortError') return;
      this.notes.replaceChildren(banner(to === 'share' ? S.photo.notShared : S.photo.notSaved, (e as Error).message, { onDismiss: () => this.notes.replaceChildren() }));
    }
  }

  /** A mouse or a finger turns the camera; the right button, Shift or two fingers move it; the wheel or a pinch zooms. */
  private point(): void {
    const { stage, pointers } = this;
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, move: e.button === 2 || e.button === 1 || e.shiftKey });
      this.el.classList.add('is-aiming');
    });
    stage.addEventListener('pointermove', (e) => {
      const at = pointers.get(e.pointerId);
      if (!at) return;
      const [dx, dy] = [e.clientX - at.x, e.clientY - at.y];
      const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(at.x - other.x, at.y - other.y);
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        // Each finger carries half of the picture.
        this.move((v) => moved(pinched(v, after / Math.max(1, before)), dx / 2, dy / 2, this.deps.tile()));
      } else this.move((v) => (at.move ? moved(v, dx, dy, this.deps.tile()) : dragged(v, dx, dy)));
      Object.assign(at, { x: e.clientX, y: e.clientY });
    });
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (!pointers.size) this.el.classList.remove('is-aiming');
    };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.move((v) => pinched(v, Math.exp(-(e.deltaMode ? e.deltaY * 16 : e.deltaY) * 0.002)));
      },
      { passive: false },
    );
  }

  private readonly release = () => this.keys.clear();

  /**
   * Every key while the screen is open: the game under it gets none. The direction keys (the player's own too) move the
   * camera, or step the look when it has the focus; Tab, Enter and Space are the page's.
   */
  private readonly key = (e: KeyboardEvent) => {
    // A question over the screen (save-retry.ts) has its own.
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.('.save-retry')) return;
    e.stopImmediatePropagation();
    // The page's own guard (main.ts) does not hear it from here.
    if (e.key === 'Backspace') e.preventDefault();
    if (e.type === 'keyup') {
      this.keys.delete(e.code);
      return;
    }
    const bound = controls.keyMap()[e.code];
    if (e.code === 'Escape' || (bound === 'b' && !e.repeat)) {
      e.preventDefault();
      this.deps.close();
      return;
    }
    const direction = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key] ?? bound;
    const zoom = { '+': 'in', '=': 'in', '-': 'out' }[e.key];
    const sideways = direction === 'left' || direction === 'right';
    if (sideways && document.activeElement?.closest('.photo-look')) {
      e.preventDefault();
      this.stepLook(direction === 'left' ? -1 : 1);
      return;
    }
    // A gamepad's d-pad on the buttons (pad-nav.ts asks with a key of its own): the focus moves.
    if (!e.isTrusted) return;
    const move = zoom ?? (direction && ['up', 'down', 'left', 'right'].includes(direction) ? `${e.shiftKey ? 'move' : 'turn'}-${direction}` : null);
    if (!move) return;
    e.preventDefault();
    if (e.repeat) return;
    this.keys.set(e.code, { move: move as CameraMove, since: performance.now() });
    this.move((v) => cameraStep(v, move as CameraMove, 0.05));
  };
}

/** A touch screen with a share sheet that takes a picture. */
function sharing(): boolean {
  return matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [new File([''], 'photo.png', { type: 'image/png' })] });
}

/** This device's time as a file name's part: 2026-12-25-18-30-05. */
export function stamp(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate()), two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())].join('-');
}
