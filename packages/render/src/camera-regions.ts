import type { Camera, Zone } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';

/** The record id of a camera between two presets: one id for the whole blend, so the renderer keeps its camera. */
export const BLEND_CAMERA_ID = 'render:camera-region' as Id;

/** `a` toward `b` by `t`, the short way round (degrees). */
const lerpAngle = (a: number, b: number, t: number) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const progress = ({ start, ticks }: { start: number; ticks: number }, now: number) => Math.min(1, Math.max(0, (now - start) / ticks));

/**
 * Zone.cameraRegions: the camera for the player's tile, blended from the camera in use when the player entered or left
 * a region to the new one over the region's `blend` ticks (leaving: the region left's). Distance, angles (the short
 * way), FOV and planes blend linearly in `now` (the tick plus the frame's alpha). A new zone or map load (`load`:
 * FieldView.loads) starts at its camera for the player's tile, with no blend. `calm` ("reduce motion"): every change is
 * a cut. Presentation only.
 */
export class CameraRegions {
  /** `leave`: the blend of the region the player is in, or was last in (the blend back). */
  private state: { zone: Id; load: number; target: Camera; from: Camera; start: number; ticks: number; leave: number; shares: [number, number] } | null = null;
  /** The last `camera` was still on its way to its preset: frames between two ticks differ. */
  blending = false;
  /** How far the last `camera` was a region's: 1 in one, 0 outside, between them in a blend. */
  share = 0;

  camera(zone: Zone, cameras: ReadonlyMap<Id, Camera>, tile: { x: number; z: number }, now: number, load: number, calm = false): Camera {
    const region = zone.cameraRegions?.find((r) => tile.x >= r.x && tile.x < r.x + r.width && tile.z >= r.z && tile.z < r.z + r.height);
    const id = region?.camera ?? zone.camera;
    const target = cameras.get(id);
    if (!target) throw new Error(`render: zone ${zone.id} names unknown camera ${id}`);
    let s = this.state;
    if (!s || s.zone !== zone.id || s.load !== load || calm) s = this.state = { zone: zone.id, load, target, from: target, start: now, ticks: 1, leave: 1, shares: [region ? 1 : 0, region ? 1 : 0] };
    else if (s.target.id !== target.id) {
      const from = this.at(s, now);
      if (from.projection !== target.projection) throw new Error(`render: zone ${zone.id}: a camera region blends ${from.id} (${from.projection}) with ${target.id} (${target.projection})`);
      s = this.state = { ...s, target, from, start: now, ticks: region?.blend ?? s.leave, shares: [this.shareAt(s, now), region ? 1 : 0] };
    }
    if (region) s.leave = region.blend;
    const out = this.at(s, now);
    this.blending = out !== s.target;
    this.share = this.shareAt(s, now);
    return out;
  }

  private shareAt(s: NonNullable<CameraRegions['state']>, now: number): number {
    return lerp(...s.shares, progress(s, now));
  }

  private at(s: NonNullable<CameraRegions['state']>, now: number): Camera {
    const t = progress(s, now);
    if (t === 1) return s.target;
    if (t === 0) return s.from;
    const { from: a, target: b } = s;
    return {
      id: BLEND_CAMERA_ID,
      distance: lerp(a.distance, b.distance, t),
      angle: [lerpAngle(a.angle[0], b.angle[0], t), lerpAngle(a.angle[1], b.angle[1], t), lerpAngle(a.angle[2], b.angle[2], t)],
      projection: b.projection,
      fovY: lerp(a.fovY, b.fovY, t),
      near: lerp(a.near, b.near, t),
      far: lerp(a.far, b.far, t),
    };
  }
}
