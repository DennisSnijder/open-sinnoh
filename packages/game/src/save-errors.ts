/** Why a save does not load. */
export class SaveError extends Error {}
/** The file is not an OpenSinnoh save at all (not JSON, or JSON of another kind). The message is for the player. */
export class NotASaveError extends SaveError {}
/** A save written by a newer version of the game than this one. The message is for the player. */
export class NewerSaveError extends SaveError {}
/**
 * A well-formed save this pack set cannot take (`validateSave`'s pack-set rule): another base pack or version, a mod
 * at another major version, or a mod the save still uses turned off.
 */
export class PackMismatchError extends SaveError {
  constructor(
    message: string,
    /** `id@version` of the packs the save needs and this run does not have (or has at another version). */
    readonly needed: readonly string[] = [],
    /** `id@version` of the packs this run has and the save cannot take (a base pack, or a mod at another major version). */
    readonly extra: readonly string[] = [],
    /** Where the save still uses a mod that is off (`state.player.zone (x:ZONE)`), the first few. */
    readonly uses: readonly string[] = [],
  ) {
    super(message);
  }
}
