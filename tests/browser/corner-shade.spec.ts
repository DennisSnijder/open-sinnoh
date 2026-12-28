/**
 * CINEMATIC's contact shade (render enhanced/scene-light.ts) on a room of our own: a wall, a floor and a box that stands a
 * little free of the wall, seen as the DS sees a room. The corners are shaded, and the wall above the box is not.
 */
import { expect, test } from '@playwright/test';

test('real corners are shaded, and the wall above furniture that stands free of it is clean', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'both qualities are drawn here');
  await page.goto('/?packs=fixture&replay');
  const shades = await page.evaluate(async () => {
    const THREE = await new Function('return import("/__test/three.js")')() as typeof import('three');
    const { SceneLightPass } = await new Function('return import("/__test/scene-light.js")')() as typeof import('../../packages/render/src/enhanced/scene-light.ts');
    const [width, height, perUnit] = [480, 360, 3.75];
    const renderer = new THREE.WebGLRenderer();
    const picture = new THREE.WebGLRenderTarget(width, height, { depthTexture: new THREE.DepthTexture(width, height, THREE.FloatType) });
    const out = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(1, 1, 1);
    const white = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(400, 80), white);
    wall.position.y = 40;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 200).rotateX(-Math.PI / 2), white);
    floor.position.z = 100;
    // 7 units free of the wall, 24 wide, 20 high.
    const box = new THREE.Mesh(new THREE.BoxGeometry(24, 20, 12), white);
    box.position.set(0, 10, 13);
    scene.add(wall, floor, box);
    const camera = new THREE.OrthographicCamera(-width / perUnit / 2, width / perUnit / 2, height / perUnit / 2, -height / perUnit / 2, 1, 1000);
    const pitch = (50 * Math.PI) / 180;
    camera.position.set(0, 15 + 400 * Math.sin(pitch), 5 + 400 * Math.cos(pitch));
    camera.lookAt(0, 15, 5);
    camera.updateMatrixWorld();
    renderer.setRenderTarget(picture);
    renderer.render(scene, camera);

    const none = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    none.needsUpdate = true;
    const zero: [number, number, number] = [0, 0, 0];
    const result: Record<string, Record<string, number[]>> = {};
    for (const low of [false, true]) {
      const pass = new SceneLightPass();
      pass.configure({ mirror: false, low, caves: false });
      pass.setPixels(width, height, 4);
      pass.set({
        camera, depth: picture.depthTexture!, field: none, target: new THREE.Vector3(), time: 0, twinkle: 0, ao: 0.55, clouds: 0,
        canopy: { amount: 0, shade: zero, sun: zero, beam: zero }, lamps: { strength: 0, map: null, middle: new THREE.Vector3() },
        cave: { amount: 0, torch: new THREE.Vector3(), actor: new THREE.Color(), heights: null }, water: 0, rain: 0, wet: 0, shine: 0,
        ground: { puddles: none, corner: new THREE.Vector2() } as never, people: [], sky: zero, glint: zero,
      });
      pass.render(renderer, out, picture);
      const pixels = new Uint8Array(width * height * 4);
      renderer.readRenderTargetPixels(out, 0, 0, width, height, pixels);
      const at = (x: number, y: number, z: number) => {
        const p = new THREE.Vector3(x, y, z).project(camera);
        return pixels[(Math.floor((p.y * 0.5 + 0.5) * height) * width + Math.floor((p.x * 0.5 + 0.5) * width)) * 4]! / 255;
      };
      const along = (n: number, f: (i: number) => [number, number, number]) => Array.from({ length: n }, (_, i) => at(...f(i)));
      result[low ? 'phone' : 'full'] = {
        // The wall shows from 12 up behind the box.
        aboveBox: along(20, (i) => [0, 13 + i, 0]),
        besideBox: along(12, (i) => [13 + i, 25, 0]),
        wallFoot: along(5, (i) => [40 + i, 1, 0]),
        floorAtWall: along(5, (i) => [40 + i, 0, 1]),
        floorAtBox: along(5, (i) => [i, 0, 20]),
        openWall: along(5, (i) => [40 + i, 25, 0]),
        openFloor: along(5, (i) => [40 + i, 0, 30]),
      };
      pass.dispose();
    }
    renderer.dispose();
    return result;
  });
  for (const [quality, s] of Object.entries(shades)) {
    const says = `${quality}: ${JSON.stringify(s)}`;
    for (const clean of [s.aboveBox!, s.besideBox!, s.openWall!, s.openFloor!]) expect(Math.min(...clean), says).toBeGreaterThan(0.99);
    for (const corner of [s.wallFoot!, s.floorAtWall!, s.floorAtBox!]) expect(Math.max(...corner), says).toBeLessThan(0.85);
  }
});
