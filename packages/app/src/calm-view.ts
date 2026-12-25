import type { FieldView } from '@opensinnoh/contracts';

const reduce = matchMedia('(prefers-reduced-motion: reduce)');

/** The field with "reduce motion": the camera does not close in at a door, and Flash lights a dark place at once. */
export function calmView(view: FieldView): FieldView {
  if (!reduce.matches) return view;
  const calm = { ...view, darkness: view.darkness?.opening ? null : view.darkness };
  delete calm.cameraFov;
  return calm;
}
