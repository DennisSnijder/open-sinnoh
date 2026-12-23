/** A Pokémon's facts as the summary prints them (INFO, SKILLS, BATTLE MOVES), shared by the summary, the party and the PC. */
import { maxPp, type Id, type Pokemon, type StatName } from '@opensinnoh/core';
import { dexOf, type MonSheetView } from '@opensinnoh/contracts';
import type { MenuContext } from './context.ts';
import type { MenuKey } from './strings.ts';

/** The five stats in the skills page order, with their labels. */
export const SKILL_STATS: { stat: StatName; label: MenuKey }[] = [
  { stat: 'attack', label: 'sumAttack' },
  { stat: 'defense', label: 'sumDefense' },
  { stat: 'spAttack', label: 'sumSpAttack' },
  { stat: 'spDefense', label: 'sumSpDefense' },
  { stat: 'speed', label: 'sumSpeed' },
];

/** A move's row: `pp` its current and largest PP, full for a move not learned yet (null). */
export function moveRow(ctx: MenuContext, id: Id, pp: { now: number; ups: number } | null): MonSheetView['moves'][number] {
  const mv = ctx.registries.moves.get(id)!;
  return { move: id, name: mv.name, type: mv.type, pp: pp ? `${pp.now}/${maxPp(mv.pp, pp.ups)}` : `${mv.pp}/${mv.pp}` };
}

export function monSheet(ctx: MenuContext, m: Pokemon): MonSheetView {
  const t = ctx.text;
  const dex = dexOf(ctx.registries);
  const nature = dex.nature(m.pid);
  const ability = m.ability ? ctx.registries.abilities.get(m.ability)! : null;
  return {
    types: [...new Set(dex.form(m.species, m.form).types)].map((id) => ({ id, name: ctx.registries.types.get(id)!.name })),
    item: { label: t.t('sumItem'), value: m.heldItem ? ctx.registries.items.get(m.heldItem)!.name : t.t('sumNone') },
    stats: SKILL_STATS.map((s) => ({ label: t.t(s.label), value: String(m.stats[s.stat]), nature: nature.up === s.stat && nature.down !== s.stat ? 'up' : nature.down === s.stat && nature.up !== s.stat ? 'down' : null })),
    ability: { label: t.t('sumAbility'), value: ability?.name ?? t.t('sumNone') },
    abilityDescription: ability ? t.text(ability.description) : '',
    moves: m.moves.map((id, i) => moveRow(ctx, id, { now: m.pp[i]!, ups: m.ppUps[i]! })),
  };
}
