import type { AiScript, Registries } from '@opensinnoh/contracts';
import { bare } from '../sim/mods.ts';
import { baseRecord, runningNumbers, type Id } from '@opensinnoh/core';

/** decomp MoveTable fields the AI reads, as decomp numbers. */
export interface AiMove {
  type: number;
  power: number;
  effect: number;
  /** CLASS_PHYSICAL 0, CLASS_SPECIAL 1, CLASS_STATUS 2. */
  class: number;
  /** Decomp RANGE_* name without the prefix. */
  range: string;
}

/** decomp ItemData fields the AI reads. */
export interface AiItem {
  holdEffect: number;
  /** The hold effect's decomp name without the prefix. */
  holdEffectName: string;
  naturalGiftPower: number;
  naturalGiftType: number;
  flingPower: number;
  /** ItemPartyParam: bit flags by name, stat stages, the HP restored (raw, 255 = all). */
  partyFlags: ReadonlySet<string>;
  stages: Readonly<Record<string, number>>;
  hpRestored: number;
}

/** The pack data the AI reads, by number (`runningNumbers`: the decomp's, a mod's above them), plus the AI script. */
export interface AiDex {
  readonly script: AiScript;
  move(move: number): AiMove;
  item(item: number): AiItem;
  /** SPECIES_DATA_ABILITY_1 and _2 (0 = none). */
  speciesAbilities(species: number): [number, number];
  /** An item id's decomp number (trainer items). */
  itemNumber(item: Id): number;
}

const CLASSES = { physical: 0, special: 1, status: 2 } as const;
const NO_MOVE: AiMove = { type: 0, power: 0, effect: 0, class: 0, range: 'SINGLE_TARGET' };
/** decomp ITEM_NONE (item 0): no hold effect; packs need not carry a record for it. */
const NO_ITEM: AiItem = { holdEffect: 0, holdEffectName: 'NONE', naturalGiftPower: 0, naturalGiftType: 0, flingPower: 0, partyFlags: new Set(), stages: {}, hpRestored: 0 };

/** Index the registries for the AI. Data gaps throw when read: the AI needs decomp numbers for everything. */
export function createAiDex(registries: Registries): AiDex {
  const scripts = [...registries.aiScripts.values()];
  if (scripts.length !== 1) throw new Error(`trainer AI: expected one aiScripts record, found ${scripts.length}`);
  const script = scripts[0]!;
  const { abilities, items, moves, species, types } = registries;
  const number = <T extends { id: Id; sourceIndex?: number }>(what: string, records: ReadonlyMap<Id, T>, id: Id | null): number => {
    if (id === null) return 0;
    const n = runningNumbers(records).of(id);
    if (n === undefined) throw new Error(`trainer AI: unknown ${what} ${id}`);
    return n;
  };
  const ability = (id: Id | null) => number('ability', abilities, (id && abilities.get(id)?.like) ?? id);
  const effects = new Map(script.battleEffects.map((e, i) => [bare(e, 'BATTLE_EFFECT_'), i]));
  const holdEffects = new Map(script.holdEffects.map((e, i) => [e, i]));
  const moveCache = new Map<number, AiMove>();
  const itemCache = new Map<number, AiItem>();
  return {
    script,
    move(n) {
      if (n === 0) return NO_MOVE;
      let m = moveCache.get(n);
      if (!m) {
        const r = runningNumbers(moves).records.get(n);
        if (!r) throw new Error(`trainer AI: no move ${n}`);
        const base = baseRecord(moves, r.id);
        // An effect of a mod's that no move of the game has is, as in the battle, what the move had, or a plain hit.
        const effect = effects.get(bare(r.effect, 'BATTLE_EFFECT_')) ?? (base === r ? undefined : effects.get(base ? bare(base.effect, 'BATTLE_EFFECT_') : 'HIT'));
        if (effect === undefined) throw new Error(`trainer AI: move ${r.id} effect ${r.effect} is not a decomp battle effect`);
        m = { type: number('type', types, r.type), power: r.power, effect, class: CLASSES[r.category], range: r.target };
        moveCache.set(n, m);
      }
      return m;
    },
    item(n) {
      if (n === 0) return NO_ITEM;
      let it = itemCache.get(n);
      if (!it) {
        const r = runningNumbers(items).records.get(n);
        if (!r) throw new Error(`trainer AI: no item ${n}`);
        const base = baseRecord(items, r.id);
        const holdEffect = holdEffects.get(r.holdEffect) ?? (base === r ? undefined : 0);
        if (holdEffect === undefined) throw new Error(`trainer AI: item ${r.id} hold effect ${r.holdEffect} is not a decomp hold effect`);
        it = {
          holdEffect,
          holdEffectName: r.holdEffect,
          naturalGiftPower: r.naturalGift?.power ?? 0,
          naturalGiftType: r.naturalGift ? number('type', types, r.naturalGift.type) : 0,
          flingPower: r.fling.power,
          partyFlags: new Set(r.partyUse?.flags ?? []),
          stages: r.partyUse?.stages ?? {},
          hpRestored: r.partyUse?.hp ?? 0,
        };
        itemCache.set(n, it);
      }
      return it;
    },
    speciesAbilities(n) {
      const s = runningNumbers(species).records.get(n);
      if (!s) throw new Error(`trainer AI: no species ${n}`);
      return [ability(s.abilities[0]), ability(s.abilities[1])];
    },
    itemNumber: (id) => number('item', items, id),
  };
}
