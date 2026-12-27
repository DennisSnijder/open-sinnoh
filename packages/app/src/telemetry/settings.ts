/**
 * The "Error reports" option: an app setting of this device (localStorage, like Zoom and Fast-forward), not a DS
 * option and not in the save. The player answers it once, in the setup before the first main menu; until then no report is sent (the anonymous
 * counts of analytics.ts do not depend on it). Changeable in Options.
 */
import { readStored, store } from '../device-store.ts';
export const REPORTS_KEY = 'lantern-nds:error-reports'; // pre-rename name, kept: players' stored data uses it

/** A stored setting, validated (device data): 'true' is on; anything else, or no answer yet, is off. */
export function parseReports(raw: string | null): boolean {
  return raw === 'true';
}

export function readReports(): boolean {
  return parseReports(readStored(REPORTS_KEY));
}

/** Whether the player has answered (or changed the setting in Options). */
export function reportsAnswered(): boolean {
  return readStored(REPORTS_KEY) !== null;
}

/** Stores the setting; returns the error message when storage refuses (private mode). */
export function storeReports(on: boolean): string | null {
  return store(REPORTS_KEY, String(on));
}
