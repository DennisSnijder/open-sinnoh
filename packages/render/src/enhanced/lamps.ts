import * as THREE from 'three';
import { PANE, type CaveLight, type GlowKind } from './light-sources.ts';

/**
 * Night glows on the map's light sources (light-sources.ts): each light-source mesh is drawn again with only its bright
 * texels (lamp glass, a lit sign, a beacon, a window pane), so a glow has the shape and colour the DS texture gives it;
 * the bloom pass then spreads it into a soft halo. Lamps add light in their texel's colour (a red beacon glows red and
 * blinks with its texture animation), a cave's crystals too; a pane turns to lamplight in its own two tones, streaks and all. A texel the field covers
 * (its depth nearer than the glow's) stays dark. Fades in with the night.
 */

/** What a lamp adds of its colour. The ROM's lamps are lit by the night, so dark; one its model draws unlit is bright already. */
const ADDS = { lit: 0.8, bright: 0.1, crystal: 0.14, lava: 0.9 };

const VERTEX = /* glsl */ `
uniform mat3 uUvTransform;
varying vec2 vUv;
varying float vDepth;
void main() {
  vUv = (uUvTransform * vec3(uv, 1.0)).xy;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D tMap;
uniform sampler2D tDepth;
uniform vec2 uSize;
uniform bool uPersp;
uniform float uNear;
uniform float uFar;
uniform float uNight;
uniform bool uWindow;
uniform float uAdds;
varying vec2 vUv;
varying float vDepth;
float linear(float d) { return uPersp ? uNear * uFar / (uFar - d * (uFar - uNear)) : uNear + d * (uFar - uNear); }
void main() {
  float scene = linear(texture2D(tDepth, gl_FragCoord.xy / uSize).r);
  float own = uPersp ? vDepth : linear(gl_FragCoord.z);
  if (scene < own - 1.0) discard;
  vec4 t = texture2D(tMap, vUv);
  if (t.a < 0.5) discard;
  float bright = max(t.r, max(t.g, t.b));
  if (uWindow) {
    float a = smoothstep(PANE_GLASS.x, PANE_GLASS.y, bright) * uNight;
    gl_FragColor = vec4(mix(PANE_DIM, PANE_BRIGHT, smoothstep(PANE_GLASS.y, 1.0, bright)) * a, a);
    return;
  }
  float lit = smoothstep(0.6, 0.95, bright);
#ifdef CRYSTAL
  gl_FragColor = vec4(t.rgb * lit * uAdds * uNight, 0.0);
#else
  gl_FragColor = vec4(mix(t.rgb, t.rgb * vec3(1.0, 0.78, 0.48), 0.5) * lit * uAdds * uNight, 0.0);
#endif
}`;

const vec = (v: readonly number[]) => `vec${v.length}(${v.map((x) => x.toFixed(3)).join(', ')})`;

function crystal(base: THREE.ShaderMaterial): THREE.ShaderMaterial {
  const material = base.clone();
  material.defines = { ...material.defines, CRYSTAL: '' };
  return material;
}

export class LampGlows {
  private readonly scene = new THREE.Scene();
  private readonly base = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // Colour over what is there, less the alpha: a lamp's 0 adds its light, a pane's covers the glass.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    defines: { PANE_DIM: vec(PANE.dim), PANE_BRIGHT: vec(PANE.bright), PANE_GLASS: vec(PANE.glass) },
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      tMap: { value: null },
      tDepth: { value: null },
      uUvTransform: { value: new THREE.Matrix3() },
      uSize: { value: new THREE.Vector2(1, 1) },
      uPersp: { value: true },
      uNear: { value: 1 },
      uFar: { value: 1000 },
      uNight: { value: 0 },
      uWindow: { value: false },
      uAdds: { value: 0 },
    },
  });
  /** One stand-in per light-source mesh (its geometry, its place), by the source mesh. */
  private proxies = new Map<THREE.Mesh, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>();
  private source: readonly THREE.Mesh[] = [];

  /** Whether there was any to draw. */
  draw(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera | THREE.OrthographicCamera, glows: readonly THREE.Mesh[], depth: THREE.Texture, width: number, height: number, persp: boolean, night: number): boolean {
    if (glows !== this.source) this.rebuild(glows);
    if (!this.proxies.size) return false;
    for (const [mesh, proxy] of this.proxies) {
      const map = (mesh.material as THREE.MeshBasicMaterial).map;
      proxy.visible = !!map && mesh.visible && !!mesh.parent?.visible;
      if (!map) continue;
      map.updateMatrix();
      proxy.matrixWorld.copy(mesh.matrixWorld);
      const u = proxy.material.uniforms;
      u.tMap!.value = map;
      (u.uUvTransform!.value as THREE.Matrix3).copy(map.matrix);
      u.tDepth!.value = depth;
      (u.uSize!.value as THREE.Vector2).set(width, height);
      u.uPersp!.value = persp;
      u.uNear!.value = camera.near;
      u.uFar!.value = camera.far;
      u.uNight!.value = night;
    }
    renderer.render(this.scene, camera);
    return true;
  }

  private rebuild(glows: readonly THREE.Mesh[]): void {
    this.source = glows;
    const keep = new Set(glows);
    for (const [mesh, proxy] of this.proxies) {
      if (keep.has(mesh)) continue;
      this.scene.remove(proxy);
      proxy.material.dispose();
      this.proxies.delete(mesh);
    }
    for (const mesh of glows) {
      // The daylight at a cave's ways out is bright as it is drawn.
      const cave = mesh.userData.said ? undefined : (mesh.userData.cave as CaveLight | undefined);
      if (this.proxies.has(mesh) || (cave && cave !== 'crystal')) continue;
      const material = cave ? crystal(this.base) : this.base.clone();
      material.uniforms.uWindow!.value = (mesh.userData.glow as GlowKind) === 'window';
      material.uniforms.uAdds!.value = cave ? ADDS.crystal : mesh.userData.glow === 'lava' ? ADDS.lava : mesh.userData.said && !mesh.userData.lit ? ADDS.bright : ADDS.lit;
      const proxy = new THREE.Mesh(mesh.geometry, material);
      proxy.matrixAutoUpdate = false;
      proxy.matrixWorldAutoUpdate = false;
      proxy.frustumCulled = false;
      this.scene.add(proxy);
      this.proxies.set(mesh, proxy);
    }
  }

  /** What a lamp and, with `caves`, a crystal glow with, for the programs asked for ahead (programs.ts). */
  static rehearsal(caves: boolean): THREE.ShaderMaterial[] {
    const { base } = new LampGlows();
    return caves ? [base, crystal(base)] : [base];
  }

  dispose(): void {
    for (const proxy of this.proxies.values()) proxy.material.dispose();
    this.proxies.clear();
    this.base.dispose();
  }
}
