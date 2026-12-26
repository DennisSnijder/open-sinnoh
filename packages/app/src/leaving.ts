/**
 * Safari cancels a page's loads the moment it is told to leave (`beforeunload`: a reload, another address), and the page
 * runs on until the next one answers. What fails in that time is no fault: it must not show the crash screen, send a
 * report, or count as a crash against the player's place. Chromium lets the loads run.
 */
const GRACE_MS = 5000;

let left = -Infinity;

export function watchLeaving(): void {
  addEventListener('beforeunload', () => (left = performance.now()));
}

/** Runs `report` now; while the page is leaving, once it turns out to have stayed. */
export function unlessLeaving(report: () => void): void {
  if (performance.now() - left > GRACE_MS) report();
  else setTimeout(report, GRACE_MS + 1);
}
