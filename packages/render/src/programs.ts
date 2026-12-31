import * as THREE from 'three';

/**
 * What is drawn once out of sight, and into what: a driver finishes a program only at its first draw, for that target's
 * formats. The materials are nobody else's and are never disposed: three.js frees a program with its last material.
 */
export interface Rehearsal {
  target: THREE.WebGLRenderTarget | null;
  objects: THREE.Object3D[];
  /** Extra non-material GPU resources created solely for rehearsal (e.g. an intermediate target), freed after rehearsing. */
  cleanup?: () => void;
}

interface Draw {
  target: Rehearsal['target'];
  object: THREE.Object3D;
}

/** What three.js has of a program that its types leave out. */
type Linked = THREE.WebGLProgram & { isReady(): boolean };

/** What a frame of play spares for new programs: ms to read what the browser says of them, or one draw. */
const SHARE = 2;
/** A slow frame spares more, as it stands for several of these (ms), but never so many that it becomes a slower one. */
const FRAME = 1000 / 60;
const MOST = 4;

/**
 * The shader programs of a canvas's renderer: a first draw with a program nobody asked for holds up its frame until the
 * driver has linked it. They are asked for ahead instead, linked while the game goes on, and kept for good.
 */
export class Programs {
  private readonly asked = new Map<string, { rehearsals: Rehearsal[]; left: Draw[]; ready: boolean }>();
  private fence: WebGLSync | null = null;
  private worked = 0;
  private readonly camera = new THREE.OrthographicCamera();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    // The browser gave the graphics back without any program.
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.fence = null;
      for (const key of this.asked.keys()) this.link(key);
    });
  }

  /** Has the browser link what `make`'s things draw with, once for each `key`. */
  ask(key: string, make: () => Rehearsal[]): void {
    if (this.asked.has(key)) return;
    const rehearsals = make();
    for (const { objects } of rehearsals) for (const o of objects) o.frustumCulled = false;
    this.asked.set(key, { rehearsals, left: [], ready: false });
    this.link(key);
  }

  /** Whether every program asked for is there, or `key`'s. */
  ready(key?: string): boolean {
    if (key !== undefined) return !!this.asked.get(key)?.ready;
    return [...this.asked.values()].every((a) => a.ready);
  }

  private link(key: string): void {
    // Once it is restored (above).
    if (this.renderer.getContext().isContextLost()) return;
    const a = this.asked.get(key)!;
    a.ready = false;
    a.left = a.rehearsals.flatMap(({ target, objects }) => objects.map((object) => ({ target, object })));
    for (const { objects } of a.rehearsals) this.renderer.compile(new THREE.Scene().add(...objects), this.camera);
    this.mark();
  }

  /** Only some browsers say when a program is linked, but all of them when they have come as far as a fence. */
  private mark(): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (this.fence) gl.deleteSync(this.fence);
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }

  /**
   * Takes them a step further, between two frames: all of it under the `black` of a map load, a little a frame in play (`SHARE`).
   * It never asks the browser what it would have to wait for the GPU to answer: the programs' logs and uniforms are read
   * before the first of them draws.
   */
  work(black: boolean): void {
    const from = performance.now();
    const shares = black ? Infinity : THREE.MathUtils.clamp(Math.round((from - this.worked) / FRAME), 1, MOST);
    this.worked = from;
    if (this.ready()) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl.isContextLost() || (this.fence && gl.getSyncParameter(this.fence, gl.SYNC_STATUS) !== gl.SIGNALED)) return;
    const programs = this.renderer.info.programs as unknown as Linked[];
    if (!programs.every((p) => p.isReady())) return;
    for (const p of programs) {
      p.getUniforms();
      if (performance.now() - from > SHARE * shares) return;
    }
    for (const a of this.asked.values()) {
      if (a.ready) continue;
      if (!a.left.length) {
        a.ready = true;
        continue;
      }
      for (const draw of a.left.splice(0, shares)) this.rehearse(draw);
      if (!a.left.length) {
        for (const r of a.rehearsals) free(r);
        this.mark();
      }
      return;
    }
  }

  /** On the screen in one pixel, which the frame after it draws over. */
  private rehearse({ target, object }: Draw): void {
    this.renderer.setRenderTarget(target);
    if (!target) {
      this.renderer.setScissor(0, 0, 1, 1);
      this.renderer.setScissorTest(true);
    }
    this.renderer.render(new THREE.Scene().add(object), this.camera);
    this.renderer.setScissorTest(false);
    this.renderer.setRenderTarget(null);
  }
}

/** What a rehearsal uploaded, less the programs. Every sprite shares three.js's one quad. */
function free({ target, objects, cleanup }: Rehearsal): void {
  target?.dispose();
  cleanup?.();
  const seen = new Set<THREE.Texture>();
  for (const o of objects as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]) {
    if (!(o instanceof THREE.Sprite)) o.geometry.dispose();
    const map = (o.material as unknown as { map?: unknown }).map;
    if (map instanceof THREE.Texture && !seen.has(map)) {
      seen.add(map);
      map.dispose();
    }
    for (const u of Object.values(o.material.uniforms ?? {})) {
      if (u.value instanceof THREE.Texture && !seen.has(u.value)) {
        seen.add(u.value);
        u.value.dispose();
      }
    }
  }
}

/** Without area, and without normals: three.js gives a mesh that has them another program. */
const NOTHING = new THREE.BufferGeometry();
NOTHING.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
NOTHING.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(6), 2));

export const drawnWith = (material: THREE.Material) => new THREE.Mesh(NOTHING, material);
