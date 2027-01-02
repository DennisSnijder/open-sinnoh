/**
 * The DS's edge lines (render composite.ts) where two polygons run into each other, as a surfing player and the Pokémon
 * under them: one line along their border, a DS pixel wide, on one side of it, and no fleck beside a round thing that sinks
 * into the ground.
 */
import { expect, test } from '@playwright/test';

test('where two polygons meet there is one whole line and no flecks', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'the pass is the same on every screen');
  await page.goto('/?packs=fixture&replay');
  const columns = await page.evaluate(async () => {
    const THREE = await new Function('return import("/__test/three.js")')() as typeof import('three');
    const { Composite, fieldOutputs } = await new Function('return import("/__test/composite.js")')() as typeof import('../../packages/render/src/composite.ts');
    const [size, dsPixel] = [160, 4];
    const renderer = new THREE.WebGLRenderer();
    renderer.setSize(size, size, false);
    const composite = new Composite();
    composite.setSize(size, size, dsPixel);
    composite.configure(null, false);
    const camera = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 1, 1000);
    camera.position.z = 500;
    const white = (polygonId: number) => fieldOutputs(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), { polygonId, fog: false });
    /** The dark pixels of each column, from the top: `[first, last]` of each run. */
    const draw = (...meshes: import('three').Mesh[]) => {
      const scene = new THREE.Scene();
      scene.add(...meshes);
      renderer.setRenderTarget(composite.target);
      renderer.setClearColor(0, 0);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      composite.draw(renderer);
      const gl = renderer.getContext();
      const pixels = new Uint8Array(size * size * 4);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return Array.from({ length: size }, (_, x) => {
        const runs: [number, number][] = [];
        for (let y = 0; y < size; y++) {
          if (pixels[((size - 1 - y) * size + x) * 4]! > 200) continue;
          const last = runs.at(-1);
          if (last && last[1] === y - 1) last[1] = y;
          else runs.push([y, y]);
        }
        return runs;
      });
    };
    const plane = (tilt: number, id: number) => new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(tilt), white(id));
    // Two planes that cross in the picture's middle, as steep as each other but for a little.
    const crossing = draw(plane(-0.5, 0), plane(0.48, 16));
    // A ball half in the ground.
    const ball = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 32), white(16));
    const sunk = draw(plane(-0.7, 0), ball);
    composite.dispose();
    renderer.dispose();
    return { crossing, sunk };
  });
  for (const [x, runs] of columns.crossing.entries()) {
    expect(runs, `column ${x}`).toHaveLength(1);
    expect(runs[0]![1] - runs[0]![0], `column ${x}`).toBe(3);
  }
  const thin = columns.sunk.flatMap((runs, x) => runs.filter(([a, b]) => b - a < 2).map((run) => `${x}: ${run.join('-')}`));
  expect(thin, 'flecks').toEqual([]);
  // Its outline is there at all.
  expect(columns.sunk.filter((runs) => runs.length).length).toBeGreaterThan(60);
});
