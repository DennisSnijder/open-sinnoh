import type { Id } from '@opensinnoh/core';
import type { ShipScene } from './boat.ts';
import type { Vec3 } from './runtime.ts';

/** ROM-local scene resources. Member keys describe provenance, not redistributed asset payloads. */
export interface StoryAssets {
  models: Record<string, ShipScene>;
  backgrounds: Record<string, Id>;
}
export interface SpearPillarAssets extends StoryAssets {
  messages: Id[];
}
export interface StoryActor {
  key: string;
  asset: string;
  tick: number;
  position: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  alpha?: number;
  /** 0.156.0. A card that shows this billboard sprite standing with its back to us, in place of its model's own pictures (the HGSS look). */
  sprite?: Id;
}
/** A temporary presentation; never a progression flag or a serialized native task. */
export interface StorySceneView {
  /** `*-field`: over the field. 0.129.0: `legend-*`, HeartGold's legends, from `GameTables.legendScenes`. */
  kind: 'spear-field' | 'spear-app' | 'dw-warp' | 'legend-field' | 'legend-app';
  phase: string;
  tick: number;
  actors: StoryActor[];
  camera?: ShipScene['camera'];
  brightness: number;
  background?: string;
  feedback?: boolean;
  scanline?: number;
  /** 0.129.0. Pictures repeated over the whole field picture, the first on top, scrolled by x/y (DS pixels). */
  overlays?: { image: string; x: number; y: number }[];
  /** 0.129.0. The camera of a `*-field` scene in place of the zone's (`FieldView.viewCamera`). */
  fieldCamera?: { camera: import('./records.ts').Camera; target: Vec3 };
}
/** Whether the scene is drawn over the field (else it fills the screen). */
export const storyOnField = (v: StorySceneView): boolean => v.kind === 'spear-field' || v.kind === 'legend-field';
