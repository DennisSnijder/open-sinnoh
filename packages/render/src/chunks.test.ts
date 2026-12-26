import * as THREE from 'three';
import { expect, it } from 'vitest';
import { landOf } from './chunks.ts';

it("a chunk's land leaves out its plain black faces: a cave's dark past the walls (Turnback Cave)", () => {
  const face = (from: number, to: number, grey: number) => {
    const g = new THREE.PlaneGeometry(to - from, to - from).rotateX(-Math.PI / 2).translate((from + to) / 2, 0, (from + to) / 2);
    return g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(grey), 3));
  };
  expect(landOf([face(-240, 112, 0.8), face(-256, 240, 0)])).toEqual({ minX: 16, maxX: 368, minZ: 16, maxZ: 368 });
  expect(landOf([face(-240, 112, 0.8).deleteAttribute('color'), face(100, 200, 0.1)])).toEqual({ minX: 16, maxX: 456, minZ: 16, maxZ: 456 });
});
