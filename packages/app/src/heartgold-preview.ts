/**
 * HeartGold as a game is a preview until it is playable (docs/research/heartgold-1.md; docs/decisions.md): off, a
 * HeartGold ROM on the game's picker imports as the follower add-on, as before, and no game choice shows. `?heartgold`
 * turns it on for this device (`lantern-nds:heartgold-preview`, a stored name that never changes), `?heartgold=0` off.
 * Removing the gate later: `heartgoldPreview` returns true.
 */
const KEY = 'lantern-nds:heartgold-preview';

let on: boolean | null = null;

/** Whether the HeartGold base game is on for this device (read once per page; `?heartgold` sets or clears it first). */
export function heartgoldPreview(): boolean {
  if (on !== null) return on;
  const param = new URLSearchParams(location.search).get('heartgold');
  try {
    if (param !== null) {
      if (param === '0') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, '1');
    }
    on = localStorage.getItem(KEY) === '1';
  } catch {
    // Blocked storage: only the URL turns it on.
    on = param !== null && param !== '0';
  }
  return on;
}
