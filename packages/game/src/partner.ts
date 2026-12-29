/** The trainers who walk with the player (Cheryl, Mira, Riley, Marley, Buck), and the end of such a walk. */
import { baseNs, type GameState, type Registries } from '@opensinnoh/contracts';
import { bySource, writeSystemVar, type Id } from '@opensinnoh/core';

/** Decomp VAR_PARTNER_TRAINER_ID. */
const VAR_PARTNER_TRAINER_ID = 0x403f;
/** The values the walks' scripts give it. */
const WALKING_PARTNERS = ['CHERYL_ETERNA_FOREST', 'MIRA_WAYWARD_CAVE', 'RILEY_IRON_ISLAND', 'MARLEY_VICTORY_ROAD', 'BUCK_STARK_MOUNTAIN'];

/**
 * Decomp FieldSystem_ClearPartnerTrainer, of a blackout: nobody walks along any more. The partner's own map puts them back
 * where they were met when it loads (its transition script resets the walk's var).
 */
export function clearPartnerTrainer(registries: Registries, state: GameState): void {
  state.hasPartner = false;
  // The fixture packs have no such var.
  if (bySource(registries.vars, VAR_PARTNER_TRAINER_ID, baseNs(registries))) writeSystemVar(registries, state, VAR_PARTNER_TRAINER_ID, 0);
}

/**
 * Up to v0.35.0-beta a blackout did not end the walk: the save says for ever that one of the five walks along, with nobody there
 * (no Fly, no Bicycle, every battle beside them). Their scripts set the flag, the trainer and the follower together, and every
 * other end of a walk clears the flag, so a walk under way always has its follower, as Amity Square's Pokémon and the rival on
 * Route 201 do. A mod's own partner who only fights along is another trainer, and stays.
 */
export function partnerOfOldSave(registries: Registries, state: GameState): void {
  if (!state.hasPartner || state.follower) return;
  const base = baseNs(registries);
  const id = bySource(registries.vars, VAR_PARTNER_TRAINER_ID, base)?.id;
  const partner = id && bySource(registries.trainers, state.vars[id] ?? 0, base);
  if (partner && WALKING_PARTNERS.some((name) => partner.id === (`${base}:TRAINER_${name}` as Id))) clearPartnerTrainer(registries, state);
}
