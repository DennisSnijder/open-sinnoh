/**
 * The visual style (DS, Subtle, Cinematic), the angled camera and the room camera: app settings of this device (localStorage), not DS
 * options and not in the save. Presentation only: the renderer's enhanced visuals (packages/render/src/enhanced). The
 * default is the DS look; replays never read these (game-view.ts keeps the DS look there).
 */
import { readStored, store } from './device-store.ts';
export const VISUAL_STYLE_KEY = 'lantern-nds:visual-style'; // the stored names keep the pre-rename prefix
export const ANGLED_CAMERA_KEY = 'lantern-nds:angled-camera';
export const ROOM_CAMERA_KEY = 'opensinnoh:room-camera';

export const VISUAL_STYLES = ['ds', 'subtle', 'cinematic'] as const;
export type VisualStyle = (typeof VISUAL_STYLES)[number];

export interface Visuals {
  style: VisualStyle;
  angledCamera: boolean;
  /** The view stops at a room's side walls in a wide window. */
  roomCamera: boolean;
}

/** The stored choice; missing, unknown or unreadable is the DS look. */
export function readVisuals(): Visuals {
  const style = readStored(VISUAL_STYLE_KEY);
  return { style: (VISUAL_STYLES as readonly string[]).includes(style ?? '') ? (style as VisualStyle) : 'ds', angledCamera: readStored(ANGLED_CAMERA_KEY) === 'on', roomCamera: readStored(ROOM_CAMERA_KEY) === 'on' };
}

/** Whether this device has chosen a style (the setup asks only until then). */
export function visualStyleChosen(): boolean {
  return readStored(VISUAL_STYLE_KEY) !== null;
}

/** Stores the choice; returns the error message when storage refuses (private mode). */
export function storeVisuals(v: Visuals): string | null {
  return store(VISUAL_STYLE_KEY, v.style) ?? store(ANGLED_CAMERA_KEY, v.angledCamera ? 'on' : 'off') ?? store(ROOM_CAMERA_KEY, v.roomCamera ? 'on' : 'off');
}
