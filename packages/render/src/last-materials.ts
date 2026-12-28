import type * as THREE from 'three';

/**
 * The materials of the last thing of each kind that is gone, kept until the next of its kind goes: three.js frees a shader
 * program with its last material, and linking it again for the next footprint, lamp or shadow holds up a frame. Only a
 * material that was drawn has a program: one that never was is let go at once, and holds no place.
 */
export class LastMaterials<Kind> {
  private readonly kept = new Map<Kind, readonly THREE.Material[]>();

  retire(kind: Kind, drawn: readonly THREE.Material[]): void {
    if (!drawn.length) return;
    for (const m of this.kept.get(kind) ?? []) m.dispose();
    this.kept.set(kind, drawn);
  }

  clear(): void {
    for (const materials of this.kept.values()) for (const m of materials) m.dispose();
    this.kept.clear();
  }
}
