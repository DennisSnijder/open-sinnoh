import * as THREE from 'three';
import type { Id } from '@opensinnoh/core';
import type { FeatureModelView, FeaturesView } from '@opensinnoh/contracts';
import { disposeGeometries, sharedCopy } from '../assets.ts';
import { fieldOutputs, fogClearing, type FieldOutput } from '../composite.ts';

const DEG = Math.PI / 180;

/**
 * The models a map feature places itself (`FieldView.features.models`; the Eterna Gym clock hands): one
 * object per key and map load, loaded by the renderer's own prop or model path, posed from the view every
 * frame (position interpolated from `prev`, the DS rotation about x, then y, then z, scale). Their animated
 * pieces are ordinary field effects. A light (Hearthome Gym's beams) blends its texels' alpha and clears the
 * fog under it (composite `fogClearing`).
 */
export class FeatureModels {
  private readonly live = new Map<string, { key: string; root: THREE.Object3D | null; mixer?: THREE.AnimationMixer; ownedMaterials: THREE.Material[] }>();
  private loads = -1;
  private disposed = false;
  /** What the last `update` placed, in values that are the same as long as the picture of it is. */
  readonly drawnAs: unknown[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    /** A prop's model with the area's prop textures, lit (the platform lift's path). */
    private readonly loadProp: (prop: Id, zone?: Id) => Promise<THREE.Object3D>,
    /** A model with its own textures (the model-object path). */
    private readonly loadModel: (model: Id) => Promise<THREE.Object3D>,
    private readonly failed: (what: string) => (e: unknown) => never,
  ) {}

  update(features: FeaturesView | undefined, loads: number, alpha: number): void {
    if (loads !== this.loads) this.clear(loads);
    this.drawnAs.length = 0;
    const want = new Map((features?.models ?? []).map((m) => [m.key, m]));
    for (const [key, entry] of this.live) {
      if (!want.has(key)) this.remove(key, entry);
    }
    for (const m of want.values()) {
      let entry = this.live.get(m.key);
      if (!entry) {
        const e: { key: string; root: THREE.Object3D | null; ownedMaterials: THREE.Material[] } = { key: m.key, root: null, ownedMaterials: [] };
        entry = e;
        this.live.set(m.key, e);
        const load = m.prop ? this.loadProp(m.prop, m.zone) : m.model ? this.loadModel(m.model) : Promise.reject(new Error(`feature model ${m.key} names neither a prop nor a model`));
        void load
          .then((root) => {
            if (this.disposed || this.live.get(m.key) !== e) {
              disposeGeometries(root);
              return;
            }
            if (m.light) e.ownedMaterials = light(root);
            e.root = root;
            this.scene.add(root);
          })
          .catch(this.failed(`feature model ${m.key}`));
      }
      if (entry.root) {
        place(entry.root, m, alpha);
        if (m.clip) pose(entry, m.clip);
        this.drawnAs.push(entry.root, ...entry.root.position, ...entry.root.quaternion, ...entry.root.scale, m.clip?.name, m.clip?.tick);
      }
    }
  }

  loading(): boolean {
    for (const e of this.live.values()) if (!e.root) return true;
    return false;
  }

  dispose(): void {
    this.disposed = true;
    this.clear(-1);
  }

  private clear(loads: number): void {
    for (const [key, e] of this.live) this.remove(key, e);
    this.loads = loads;
  }

  private remove(key: string, entry: { root: THREE.Object3D | null; mixer?: THREE.AnimationMixer; ownedMaterials: THREE.Material[] }): void {
    this.live.delete(key);
    if (!entry.root) return;
    this.scene.remove(entry.root);
    if (entry.mixer) {
      entry.mixer.stopAllAction();
      entry.mixer.uncacheRoot(entry.root);
    }
    disposeGeometries(entry.root);
    for (const m of entry.ownedMaterials) m.dispose();
  }
}

/** A joint clip of the model at a tick (30 Hz; the prop's glTF animation by name). */
function pose(entry: { root: THREE.Object3D | null; mixer?: THREE.AnimationMixer }, clip: { name: string; tick: number }): void {
  const root = entry.root!;
  const animations = (root.userData.animations ?? []) as THREE.AnimationClip[];
  const c = animations.find((a) => a.name === clip.name);
  if (!c) throw new Error(`render: model has no clip ${clip.name}`);
  entry.mixer ??= new THREE.AnimationMixer(root);
  const action = entry.mixer.clipAction(c);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  action.time = clip.tick / 30;
  entry.mixer.update(0);
}

function place(root: THREE.Object3D, m: FeatureModelView, alpha: number): void {
  const prev = m.prev ?? m.position;
  root.position.set(...([0, 1, 2].map((k) => prev[k]! + (m.position[k]! - prev[k]!) * alpha) as [number, number, number]));
  // MTX_Rot33Angles: x first, then y, then z (three's ZYX order).
  root.rotation.set(m.rotation[0] * DEG, m.rotation[1] * DEG, m.rotation[2] * DEG, 'ZYX');
  root.scale.set(...(m.scale ?? [1, 1, 1]));
}

/** A light's own materials: a field effect on the DS, so drawn nearer (draw-order.ts), or a wall it reaches cuts it off; they clear the fog flag where they draw (the beam's a5i3 texels blend as on every map material). */
function light(root: THREE.Object3D): THREE.Material[] {
  const owned: THREE.Material[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const source = mesh.material as THREE.MeshBasicMaterial;
    const material = fogClearing(fieldOutputs(sharedCopy(source), { ...(source.userData.fieldOutput as FieldOutput), nearer: true }));
    mesh.material = material;
    owned.push(material);
  });
  return owned;
}
