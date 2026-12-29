/** Why a save does not load. */
export class SaveError extends Error {}
/** The file is not an OpenSinnoh save at all (not JSON, or JSON of another kind). The message is for the player. */
export class NotASaveError extends SaveError {}
/** A save written by a newer version of the game than this one: a newer schema, or a field this one does not know. */
export class NewerSaveError extends SaveError {}
/** A Pokémon the save keeps that is of a mod: its name (nickname, else species) and where it is. */
export interface UsedPokemon {
  /** Null: an egg, or a Pokémon only the mod could name. */
  name: string | null;
  in: 'party' | 'daycare' | { box: number; name: string };
}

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
    /** The Pokémon among them, the first few. */
    readonly pokemon: readonly UsedPokemon[] = [],
    /** The names of `needed` and `extra` by id, those the save or the packs know. */
    readonly names: Readonly<Record<string, string>> = {},
    /** The player stands in a place of an add-on that no mod opens now (`PackManifest.opens`): the add-on and the place's name. */
    readonly closed: { addon: string; place: string } | null = null,
  ) {
    super(message);
  }
}
