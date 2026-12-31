/** The trade scene's 3D Poké Ball (`TradeView.ball`), drawn at 256×192 as the DS does and laid over the scene's canvas. */
import { steady } from '@opensinnoh/render/canvas-reads';
import * as THREE from 'three';
import type { AssetSource, TradeBallView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { AssetCache, disposeTree } from '@opensinnoh/render';
import { dsMaterials } from '../title/model3d.ts';

const W = 256;
const H = 192;
/** Trade3DScene_InitCamera's clip planes. */
const CLIP = [1, 1000] as const;
/** The colour of a solid shape's edge (G3X_SetEdgeColorTable: 4, 4, 4 of 31). */
const EDGE = 33;

export class TradeBall {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
  private readonly scene = new THREE.Scene();
  private readonly root = new THREE.Group();
  private readonly picture_ = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly assets: AssetCache;
  private loaded = false;
  private disposed = false;

  /** `ready` runs once the model has loaded. */
  constructor(assets: AssetSource, gltf: Id, ready: () => void) {
    this.assets = new AssetCache(assets);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W, H, false);
    this.picture_.width = W;
    this.picture_.height = H;
    this.g = this.picture_.getContext('2d', { willReadFrequently: true })!;
    this.root.rotation.order = 'XYZ';
    this.scene.add(this.root);
    void this.assets.model(gltf).then(({ scene }) => {
      if (this.disposed) return;
      // One white light into the screen.
      const only = (i: number) => new THREE.Vector3().setScalar(i === 0 ? 1 : 0);
      dsMaterials(scene, { dir: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 0, -1)), color: [0, 1, 2, 3].map(only) }, 1);
      this.root.add(scene);
      this.loaded = true;
      ready();
    });
  }

  /** Releases the WebGL context, scene, and cached model when leaving the trade scene. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loaded = false;
    disposeTree(this.scene);
    this.assets.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.picture_.width = this.picture_.height = 0;
  }

  /** The ball alone on a clear screen, `edged` with the DS's edge marking and `white` (0–1) of the way to white; null until loaded. */
  picture(b: TradeBallView, edged: boolean, white: number): HTMLCanvasElement | null {
    if (!this.loaded) return null;
    const { position, target, halfFov, ortho } = b.camera;
    const distance = Math.hypot(...position.map((v, i) => v - target[i]!));
    const top = Math.tan(THREE.MathUtils.degToRad(halfFov)) * distance;
    const camera = ortho ? new THREE.OrthographicCamera((-top * W) / H, (top * W) / H, top, -top, ...CLIP) : new THREE.PerspectiveCamera(halfFov * 2, W / H, ...CLIP);
    camera.position.set(...position);
    camera.lookAt(...target);
    this.root.position.set(...b.position);
    this.root.rotation.set(...b.rotation);
    this.root.scale.setScalar(b.scale);
    this.renderer.render(this.scene, camera);
    const g = this.g;
    g.globalCompositeOperation = 'copy';
    g.drawImage(this.renderer.domElement, 0, 0);
    if (edged) this.edge();
    if (white) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = `rgb(255 255 255 / ${white})`;
      g.fillRect(0, 0, W, H);
    }
    return this.picture_;
  }

  /** The outermost pixels in the edge colour. */
  private edge(): void {
    const img = steady(this.g.getImageData(0, 0, W, H));
    const { data } = img;
    const solid = Uint8Array.from({ length: W * H }, (_, i) => (data[i * 4 + 3]! ? 1 : 0));
    for (let i = 0; i < solid.length; i++) {
      if (!solid[i]) continue;
      const x = i % W;
      if ((x > 0 && !solid[i - 1]) || (x < W - 1 && !solid[i + 1]) || solid[i - W] === 0 || solid[i + W] === 0) data.fill(EDGE, i * 4, i * 4 + 3);
    }
    this.g.putImageData(img, 0, 0);
  }
}
