import { expect, it, vi } from 'vitest';
import type { FieldView, Registries } from '@opensinnoh/contracts';
import { cutInView } from './cut-ins.ts';

const registries = { zones: new Map([['zone', { camera: 'camera' }]]), cameras: new Map([['camera', { distance: 600, angle: [0, 0, 0], fovY: 15 }]]) } as unknown as Registries;
const view = { zone: 'zone', camera: { cur: [0, 0, 0] } } as unknown as FieldView;

it("a legendary Pokémon's cut-in hides the weather's flat layer from its first tick, as the DS does; others keep it", () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const off = (cutIn: 'mythical' | 'legendary' | 'grass-lower', tick: number) => cutInView(view, { cutIn, tick, foe: '' }, registries).weatherLayerOff;
  for (const tick of [0, 20, 200]) {
    expect(off('mythical', tick)).toBe(true);
    expect(off('legendary', tick)).toBe(true);
    expect(off('grass-lower', tick)).toBeUndefined();
  }
  expect(cutInView(view, undefined, registries)).toBe(view);
  vi.unstubAllGlobals();
});
