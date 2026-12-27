/**
 * The steps that bring a stored import from one importer version to the next, so that a change of the importer need not
 * cost the player their ROM (docs/development.md, "A change of what the importer writes"). What each one does is in
 * import-steps.ts, which only the import worker loads; upgrade-import.ts runs them. The page plans with this list, and the
 * build tells the versions before it what it can upgrade (vite.config.ts, update-roms.ts): it imports nothing.
 *
 * A version without a step to the next is normal: its imports are converted again, from the kept ROM or the player's file.
 */
export interface Upgrade {
  /** The importer version it starts from and the one it gives (packages/app/src/importer.ts). One step each. */
  from: string;
  to: string;
  /** It reads the ROM: it runs only where the ROM is kept (kept-rom.ts), which HeartGold's never is. */
  rom: boolean;
}

export const UPGRADES = [{ from: 'platinum-124', to: 'platinum-125', rom: false }] as const satisfies readonly Upgrade[];

/** The steps from version `from` to version `to`, in order; null when a step is missing. */
export function upgradePath(from: string, to: string, steps: readonly Upgrade[] = UPGRADES): Upgrade[] | null {
  const path: Upgrade[] = [];
  for (let at = from; at !== to; ) {
    const step = steps.find((s) => s.from === at);
    if (!step) return null;
    path.push(step);
    at = step.to;
  }
  return path;
}

/** What a build does with the imports of the versions before it, for the pages that wait to be replaced by it (public/sw.js). */
export type Announced<Kind extends string = string> = Record<Kind, string> & {
  /** The importer versions it plays without the player's file, its own among them, and whether the kept ROM is needed for it. */
  plays: Record<string, boolean>;
};

/**
 * `versions`: the build's importers. OpenSinnoh up to v0.33.0 knows only the version of each kind, and says that the ROM is
 * needed when its own import has another one: it is told the oldest version that needs no ROM, which is its own when this
 * build upgrades it.
 */
export function announce<Kind extends string>(versions: Record<Kind, string>, steps: readonly Upgrade[] = UPGRADES): Announced<Kind> {
  const plays: Record<string, boolean> = {};
  const oldest: Record<string, string> = { ...versions };
  for (const [kind, version] of Object.entries<string>(versions)) {
    let rom = false;
    for (let at: string | undefined = version; at !== undefined; ) {
      plays[at] = rom;
      if (!rom) oldest[kind] = at;
      const step = steps.find((s) => s.to === at);
      rom ||= step?.rom ?? false;
      at = step?.from;
    }
  }
  return { ...(oldest as Record<Kind, string>), plays } as Announced<Kind>;
}
