import { expect, it, vi } from 'vitest';
import type { FieldView, Registries } from '@opensinnoh/contracts';
import { CutIns, cutInView, type CutInDeps } from './cut-ins.ts';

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

it("a League cut-in waits for the player's own picture, whichever look it is of; the others have none", () => {
  const asked: string[] = [];
  let here = false;
  const art = new CutIns({ ns: (path: string) => `p:${path}`, player: () => 'hgss:ui2d/cut_in/player_female', sheet: (id: string) => (asked.push(id), id.startsWith('hgss:') && !here ? null : {}) } as unknown as CutInDeps);
  expect(art.ready({ cutIn: 'league-cynthia', tick: 0, foe: '' })).toBe(false);
  here = true;
  expect(art.ready({ cutIn: 'league-cynthia', tick: 0, foe: '' })).toBe(true);
  expect(asked.filter((id) => id.includes('player'))).toEqual(['hgss:ui2d/cut_in/player_female', 'hgss:ui2d/cut_in/player_female']);
  here = false;
  expect(art.ready({ cutIn: 'leader-roark', tick: 0, foe: '' })).toBe(true);
});
