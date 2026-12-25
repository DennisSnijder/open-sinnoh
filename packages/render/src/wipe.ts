import * as THREE from 'three';
import type { FadeShape } from '@opensinnoh/contracts';

/**
 * The screen fades with a shape (decomp src/screen_fade_funcs.c): black closes over the view, or draws back, along an
 * edge instead of darkening it. The view is wider or taller than the DS's 256 × 192, so a shape opens the same share of it
 * as on the DS, in whole DS px from the view's middle (the DS screen's own).
 */
const SHAPES: Record<FadeShape, number> = { top: 0, bottom: 1, left: 2, right: 3, middle: 4, circle: 5, wedge: 6 };
/** The circle starts 256 px wide around a screen whose corners are 160 px from its middle. */
const CIRCLE = 256 / Math.hypot(128, 96);

export interface Wipe {
  mesh: THREE.Mesh;
  /** `open`: the share of the way open (0 all black, 1 clear); `buffer` and `dsPixel` in buffer px. */
  pose(shape: FadeShape, open: number, buffer: { x: number; y: number }, dsPixel: number): void;
}

export function createWipe(): Wipe {
  const uniforms = { uShape: { value: 0 }, uOpen: { value: 0 }, uView: { value: new THREE.Vector2() }, uPixel: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform int uShape;
      uniform float uOpen, uPixel;
      uniform vec2 uView; // the view in DS px
      void main() {
        vec2 p = floor(gl_FragCoord.xy / uPixel - uView * 0.5) + 0.5;
        vec2 edge = uView * 0.5;
        bool open;
        if (uShape == 0) open = edge.y - p.y < floor(uOpen * uView.y);
        else if (uShape == 1) open = edge.y + p.y < floor(uOpen * uView.y);
        else if (uShape == 2) open = edge.x + p.x < floor(uOpen * uView.x);
        else if (uShape == 3) open = edge.x - p.x < floor(uOpen * uView.x);
        else if (uShape == 4) open = abs(p.y) < floor(uOpen * edge.y);
        else if (uShape == 5) open = length(p) < floor(uOpen * length(edge) * ${CIRCLE.toFixed(4)});
        else open = abs(p.x) < tan(radians(90.0 * uOpen)) * (edge.y - p.y);
        if (open) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      }`,
  });
  return {
    mesh: new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material),
    pose(shape, open, buffer, dsPixel) {
      uniforms.uShape.value = SHAPES[shape];
      uniforms.uOpen.value = open;
      uniforms.uView.value.set(buffer.x / dsPixel, buffer.y / dsPixel);
      uniforms.uPixel.value = dsPixel;
    },
  };
}
