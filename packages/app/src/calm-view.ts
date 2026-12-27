import { reducedMotion } from '@opensinnoh/render/motion';
import type { FadeView, FieldView } from '@opensinnoh/contracts';

const reduce = reducedMotion();

/** The field with "reduce motion": the camera does not close in at a door, and Flash lights a dark place at once. */
export function calmView(view: FieldView): FieldView {
  if (!reduce.matches) return view;
  const calm = { ...view, darkness: view.darkness?.opening ? null : view.darkness };
  delete calm.cameraFov;
  return calm;
}

/** The screen's fade with "reduce motion": no shape sweeps over the view, the whole of it fades in the same time. */
export function calmFade(fade: FadeView | null): FadeView | null {
  if (!fade?.shape || !reduce.matches) return fade;
  const plain = { ...fade };
  delete plain.shape;
  return plain;
}
