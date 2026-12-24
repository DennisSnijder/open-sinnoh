import * as THREE from 'three';
import type { Camera as CameraRecord } from '@opensinnoh/contracts';

export const DEG = Math.PI / 180;

/**
 * The camera's offset from its target for a preset (pitch about X, then yaw about Y); `zoom` is added to its distance
 * (FieldView.cameraDistance: Fly's and Teleport's zoom).
 */
export function cameraOffset(rec: CameraRecord, out: THREE.Vector3, zoom = 0): THREE.Vector3 {
  const pitch = rec.angle[0] * DEG;
  const distance = rec.distance + zoom;
  return out.set(0, -Math.sin(pitch) * distance, Math.cos(pitch) * distance).applyAxisAngle(new THREE.Vector3(0, 1, 0), rec.angle[1] * DEG);
}

/**
 * Rotation from view space to world space for a camera preset. The probe is a camera: three's `lookAt` points a
 * camera's -Z at the target (a plain Object3D's +Z), so a camera-facing normal is +Z in view space, as on the DS
 * (GBATEK "DS 3D Polygon Light Parameters": the camera looks down -Z).
 */
export function viewToWorld(rec: CameraRecord): THREE.Quaternion {
  const probe = new THREE.PerspectiveCamera();
  cameraOffset(rec, probe.position);
  probe.lookAt(0, 0, 0);
  if (rec.angle[2]) probe.rotateZ(rec.angle[2] * DEG);
  return probe.quaternion;
}

/**
 * Where the view's corner rays meet the ground plane through the camera target, relative to the target
 * (world units). A ray above the horizon, or one reaching past the far plane, stops at the far plane.
 */
export function groundReach(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera, rec: CameraRecord): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const probe = camera.clone();
  cameraOffset(rec, probe.position);
  probe.lookAt(0, 0, 0);
  if (rec.angle[2]) probe.rotateZ(rec.angle[2] * DEG);
  probe.updateMatrixWorld();
  const r = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const near = new THREE.Vector3(x, y, -1).unproject(probe);
    const far = new THREE.Vector3(x, y, 1).unproject(probe);
    const t = near.y > 0 && far.y < 0 ? near.y / (near.y - far.y) : 1;
    const p = near.lerp(far, t);
    r.minX = Math.min(r.minX, p.x);
    r.maxX = Math.max(r.maxX, p.x);
    r.minZ = Math.min(r.minZ, p.z);
    r.maxZ = Math.max(r.maxZ, p.z);
  }
  return r;
}
