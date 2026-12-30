import * as THREE from 'three';

/** What the field is drawn into: its colour, its second target (composite.ts `FieldOutput`), and its depth with the polygon ID of the last translucent pixel (draw-order.ts `translucentId`). */
export function fieldTarget(): THREE.WebGLRenderTarget {
  const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type);
  depthTexture.format = THREE.DepthStencilFormat;
  return new THREE.WebGLRenderTarget(1, 1, { count: 2, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, stencilBuffer: true, depthTexture });
}

/**
 * Makes a field target the one drawn into and clears it: colour black at alpha 0, and the rear plane's polygon ID 63 with
 * no fog (the field's G3X_SetClearColor(black, 0, max depth, 63, FALSE)), so polygons get edges against it.
 */
export function clearFieldTarget(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): void {
  renderer.setRenderTarget(target);
  renderer.clear();
  const gl = renderer.getContext() as WebGL2RenderingContext;
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.clearBufferfv(gl.COLOR, 1, [1, 0, 0, 0]);
}
