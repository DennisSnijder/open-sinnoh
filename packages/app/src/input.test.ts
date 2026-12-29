/** The keyboard and the pads, from the browser's events and polls to the frames the game samples (the menus' real buttons: input-feel.spec.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachKeyboard, InputState, movesFocus, pollGamepads, stickDirection, type StickDir } from './input.ts';

/** A focused button of an open menu: under the game's cursor (`app`), or where the player's Tab went. */
class MenuButton {
  constructor(readonly app: boolean) {}
  closest(selector: string): MenuButton | null {
    return selector.startsWith('[data-screen]') ? this : null;
  }
  matches(): boolean {
    return this.app;
  }
}

/** A corner button of the game screen: no menu around it. */
class CornerButton extends MenuButton {
  blurred = false;
  constructor() {
    super(false);
  }
  override closest(): null {
    return null;
  }
  blur(): void {
    this.blurred = true;
  }
}

describe('the keyboard', () => {
  let input: InputState;
  let page: EventTarget;
  beforeEach(() => {
    vi.stubGlobal('HTMLElement', MenuButton);
    attachKeyboard((page = new EventTarget()) as Window, (input = new InputState()));
  });
  afterEach(() => vi.unstubAllGlobals());

  /** Sends a key event; answers whether it was kept from the browser. */
  const key = (type: 'keydown' | 'keyup', code: string, { target, ...o }: { target?: MenuButton; repeat?: boolean; ctrlKey?: boolean; metaKey?: boolean; key?: string } = {}) => {
    const e = Object.assign(new Event(type, { cancelable: true }), { code, ...o });
    if (target) Object.defineProperty(e, 'target', { value: target });
    page.dispatchEvent(e);
    return e.defaultPrevented;
  };

  it('lets a direction go when it is released under a modifier', () => {
    key('keydown', 'ArrowRight');
    input.frame();
    key('keyup', 'ArrowRight', { ctrlKey: true });
    expect(input.frame().held).toEqual([]);
  });

  it('lets everything go with Cmd: macOS sends no release of a key let go while it is down', () => {
    key('keydown', 'ArrowRight');
    key('keyup', 'MetaLeft', { key: 'Meta' });
    input.frame();
    expect(input.frame().held).toEqual([]);
  });

  it("takes the system's repeat as no press, also after the window lost the focus", () => {
    key('keydown', 'KeyC');
    expect(input.frame().pressed).toEqual(['x']);
    page.dispatchEvent(new Event('blur'));
    input.frame();
    expect(key('keydown', 'KeyC', { repeat: true })).toBe(true);
    expect(input.frame()).toEqual({ held: [], pressed: [], touch: null });
  });

  it('Space and Enter on the button under the cursor are A as they go down', () => {
    for (const code of ['Space', 'Enter']) {
      const target = new MenuButton(true);
      expect(key('keydown', code, { target })).toBe(true);
      expect(input.frame().pressed).toEqual(['a']);
      expect(key('keyup', code, { target })).toBe(true);
      expect(input.frame().held).toEqual([]);
    }
  });

  it('Space and Enter on a button the player tabbed to are its own, once', () => {
    const target = new MenuButton(false);
    for (const code of ['Space', 'Enter']) {
      expect(key('keydown', code, { target })).toBe(false);
      expect(key('keydown', code, { target, repeat: true })).toBe(true);
      expect(key('keyup', code, { target })).toBe(false);
    }
    expect(input.frame().pressed).toEqual([]);
  });

  it('Tab from a corner button goes on, and Space and Enter press it, once Tab has reached it; a click or a direction gives them back', () => {
    const button = new CornerButton();
    const tab = (target: MenuButton | null, shiftKey = false) => movesFocus({ code: 'Tab', shiftKey, target } as unknown as KeyboardEvent);
    const reach = () => {
      key('keydown', 'Tab');
      const e = new Event('focusin');
      Object.defineProperty(e, 'target', { value: button });
      page.dispatchEvent(e);
    };
    // Fast-forward's key, but back through the page always.
    expect(tab(null)).toBe(false);
    expect(tab(null, true)).toBe(true);
    // A button clicked has the focus too, and the keys stay the game's.
    expect(tab(button)).toBe(false);
    expect(key('keydown', 'Space', { target: button })).toBe(true);
    expect(input.frame().pressed).toEqual(['a']);
    key('keyup', 'Space');
    input.frame();
    reach();
    expect(tab(button)).toBe(true);
    for (const code of ['Space', 'Enter']) expect(key('keydown', code, { target: button })).toBe(false);
    expect(input.frame().pressed).toEqual([]);
    key('keydown', 'ArrowUp', { target: button });
    expect(input.frame().pressed).toEqual(['up']);
    expect(button.blurred).toBe(true);
    expect(tab(button)).toBe(false);
    reach();
    page.dispatchEvent(new Event('pointerdown'));
    expect(tab(button)).toBe(false);
  });

  it('Enter is A where Start does nothing, until it is let go', () => {
    page = new EventTarget();
    let idle = true;
    attachKeyboard(page as Window, input, () => idle);
    key('keydown', 'Enter');
    expect(input.frame()).toMatchObject({ held: ['a'], pressed: ['a'] });
    // The message closed under the held key: no Start follows, and the next press is one.
    idle = false;
    expect(input.frame()).toMatchObject({ held: ['a'], pressed: [] });
    key('keyup', 'Enter');
    expect(input.frame().held).toEqual([]);
    key('keydown', 'Enter');
    expect(input.frame().pressed).toEqual(['start']);
  });

  it('a key held as a menu opens lets go as the button it was', () => {
    key('keydown', 'Enter');
    expect(input.frame().held).toEqual(['start']);
    const target = new MenuButton(true);
    expect(key('keydown', 'Enter', { target, repeat: true })).toBe(true);
    expect(input.frame().pressed).toEqual([]);
    key('keyup', 'Enter', { target });
    expect(input.frame().held).toEqual([]);
  });
});

describe('what is held', () => {
  it('is all let go at once: buttons, fingers and touches', () => {
    const input = new InputState();
    input.set('screen-a', 'a', true);
    input.setAll('dpad-7', ['up']);
    input.setTouch('panel', { x: 1, y: 2 });
    input.frame();
    input.release();
    expect(input.frame()).toEqual({ held: [], pressed: [], touch: null });
  });

  it("a touch on a script's box keeps the screen it is on, or the script does not take it", () => {
    const input = new InputState();
    input.setTouch('overlay', { x: 210, y: 110, screen: 'main' });
    expect(input.frame().touch).toEqual({ x: 210, y: 110, screen: 'main' });
  });
});

describe('the pads', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('a press between two ticks arrives once, and one release between two presses is seen', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false }));
    vi.stubGlobal('navigator', { getGamepads: () => [{ mapping: 'standard', id: 'Test pad', buttons, axes: [0, 0] }] });
    const input = new InputState();
    const read = (down: boolean) => {
      buttons[0]!.pressed = down;
      pollGamepads(input);
    };
    read(true);
    read(false);
    expect(input.frame()).toEqual({ held: ['a'], pressed: ['a'], touch: null });
    expect(input.frame()).toEqual({ held: [], pressed: [], touch: null });
    read(true);
    expect(input.frame().pressed).toEqual(['a']);
    read(true);
    expect(input.frame().pressed).toEqual([]);
    read(false);
    read(true);
    expect(input.frame().pressed).toEqual(['a']);
  });

  it('a stick keeps its direction about the diagonal and just under the dead zone', () => {
    const at = (degrees: number, held: StickDir | null, reach = 0.9) => stickDirection(reach * Math.cos((degrees * Math.PI) / 180), -reach * Math.sin((degrees * Math.PI) / 180), 50, held);
    expect(at(50, 'right')).toBe('right');
    expect(at(57, 'right')).toBe('up');
    expect(at(40, 'up')).toBe('up');
    expect(at(33, 'up')).toBe('right');
    expect(at(180, 'right')).toBe('left');
    expect(at(0, null, 0.45)).toBeNull();
    expect(at(0, 'right', 0.45)).toBe('right');
    expect(at(0, 'right', 0.39)).toBeNull();
    // The smallest dead zone still lets go.
    expect(stickDirection(0.03, 0, 10, 'right')).toBeNull();
  });
});
