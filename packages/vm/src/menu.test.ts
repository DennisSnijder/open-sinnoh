import { describe, expect, it } from 'vitest';
import type { Button } from '@opensinnoh/core';
import { ScriptMenu, type MenuKind } from './menu.ts';

function shown(kind: MenuKind, entries = 20) {
  const menu = new ScriptMenu({ x: 0, y: 0 }, 0, true, 0);
  for (let i = 0; i < entries; i++) menu.add({ text: `${i}`, index: i });
  menu.show(kind, () => 8);
  const step = (held: Button[], pressed: Button[] = []) => menu.step({ held, pressed, touch: null }, null);
  // Its input starts 3 ticks after it opens.
  for (let i = 0; i < 3; i++) step([]);
  const hold = (b: Button, ticks: number) => {
    const from = menu.view().cursor;
    for (let t = 0; t < ticks; t++) step([b], t ? [] : [b]);
    return menu.view().cursor - from;
  };
  return { menu, hold };
}

describe('a held direction', () => {
  it('repeats in a list after 8 ticks, then every 4, by the page too (ListMenu_ProcessInput)', () => {
    const { hold } = shown('list');
    expect(hold('down', 8)).toBe(1);
    expect(hold('down', 9)).toBe(2);
    expect(hold('up', 17)).toBe(-3);
    expect(hold('right', 9)).toBe(16);
  });

  it('moves once in the short choice menus (Menu_ProcessInput)', () => {
    expect(shown('single').hold('down', 30)).toBe(1);
  });
});
