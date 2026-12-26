import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Id } from '@opensinnoh/core';
import { moveTexture, showAlpha } from './materials.ts';

describe('a material that fades', () => {
  it('is drawn opaque at 31, by its translucent part below, not at all at 0', () => {
    const [opaque, part] = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
    const shown = (alpha: number, partial = false) => {
      showAlpha(opaque, part, partial, alpha);
      return [opaque.visible, part.visible];
    };
    expect(shown(31)).toEqual([true, false]);
    expect(shown(31, true)).toEqual([true, true]);
    expect(shown(16)).toEqual([false, true]);
    expect(part.opacity).toBeCloseTo(16 / 31);
    expect(shown(0, true)).toEqual([false, false]);
  });
});

describe('a texture that turns', () => {
  it('turns clockwise about its middle, and moves', () => {
    const map = new THREE.Texture();
    const at = (u: number, v: number) => {
      map.updateMatrix();
      const p = new THREE.Vector2(u, v).applyMatrix3(map.matrix);
      return [p.x, p.y].map((n) => Math.round(n * 1000) / 1000 + 0);
    };
    const anim = { id: 'fixture:TURN' as Id, kind: 'scroll' as const, material: 'leaf', frames: 2, translateS: [0, 0.25], translateT: 0, rotation: [90, 0] };
    moveTexture(map, anim, 0);
    expect(at(0.5, 0.5)).toEqual([0.5, 0.5]);
    // The picture's left edge is at the top now (rows go down, as in a glTF).
    expect(at(0.5, 0)).toEqual([0, 0.5]);
    moveTexture(map, anim, 1);
    expect(at(0.5, 0.5)).toEqual([0.75, 0.5]);
  });
});
