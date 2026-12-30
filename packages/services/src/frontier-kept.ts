/**
 * A Frontier challenge's facility in the kept place (contracts `FrontierRun`): its own fields are plain data, all but the
 * ones named in `deps`, what it works on.
 */
export const keptFields = (facility: object, deps: readonly string[]): Record<string, unknown> => Object.fromEntries(Object.entries(facility).filter(([k]) => !deps.includes(k)));

/** The facility again, from `keptFields` and what it works on. Its constructor starts or resumes a challenge, so it does not run. */
export const fromKept = <T extends object>(facility: { prototype: T }, kept: object, deps: object): T => Object.assign(Object.create(facility.prototype) as T, kept, deps);
