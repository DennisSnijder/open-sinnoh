/**
 * "Reduce motion": the system's setting, or the player's own (Options, Device: `setReduceMotion`). Presentation only.
 */
let asked = false;

export function setReduceMotion(on: boolean): void {
  asked = on;
}

/** Whether motion is reduced now: read `matches` where it is used, both can change while the page is open. */
export function reducedMotion(): { readonly matches: boolean } {
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  return {
    get matches() {
      return asked || system.matches;
    },
  };
}
