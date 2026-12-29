/**
 * The `gen4os` dex mod: @pkmn/sim's gen 4 data with the packs' records written over it, so the ROM and
 * mods are authoritative for numbers (base stats, types, power, accuracy, PP, priority) and Showdown supplies
 * behaviour by move, ability and item id. Records the sim does not know (the fixture's original creatures,
 * mod additions) become custom entries. What mods add and change is in `mods.ts`.
 *
 * Building it only pairs ids: a ROM record no mod touched is written over the sim's entry when a battle first asks for
 * it (`lazy.ts`). Any other record is dealt with at once, since what it becomes depends on the ones before it.
 *
 * Also the hidden "pass" move, which the controller gives a battler for a turn spent outside the sim (a failed run, a
 * bag item, a trainer's item), so the others still act. It never runs: its before-turn callback takes it out of the
 * queue, so no move-time effect sees it (Taunt, a Choice lock, sleep, paralysis or confusion would stop or hurt it,
 * Encore would replace it, and it would become the battler's last move for Mimic, Sketch and Copycat; on the DS an
 * item turn is no move).
 */
import { type ActiveMove, Battle, Dex, Pokemon as SimPokemon, toID } from '@pkmn/sim';
import { baseRecord, nsOf, monGender, type Dex as MonDex, type Id, type Pokemon } from '@opensinnoh/core';
import { dexOf, type BattleKind, type BattleWeather, type Move, type Registries, type Species, type StubLog } from '@opensinnoh/contracts';
import { accuracyAbilities, accuracyItems, accuracyMoves, accuracyScripts } from './accuracy.ts';
import { cure, CURES, itemAbilities, itemItems, itemMoves, plainItem, type ItemParents } from './items.ts';
import { beatUpHits, damageAbilities, damageItems, damageScripts } from './damage.ts';
import { weatherHeal, wish } from './heals.ts';
import { lockedmove, rampageScripts } from './rampage.ts';
import { substitute } from './substitute.ts';
import { endAction, moveMemoryScripts, sketch, torment } from './move-memory.ts';
import { skilllink } from './multihit.ts';
import { pursuit } from './pursuit.ts';
import { fleeMoves, smokeball } from './flee.ts';
import { drawnTurns, shedskin } from './lasting.ts';
import { hazards, runSwitch } from './switch-in.ts';
import { settings } from './setting.ts';
import { terrainMoves } from './terrain.ts';
import { joined, patchedTable, type Table } from './lazy.ts';
import { asLender, bare, hasMods, kingsRockItems, lentLocks, modded, modMoves, numbersOf, plainMove, ROM_NAMESPACES, simTypes, typeChart, type BattleGap } from './mods.ts';
import { lacksLaterGames, loadLaterGames } from './tables.ts';
import { reasonAbilities, reasonConditions, reasonMoves, type Parents } from './reasons.ts';

export const PASS_MOVE = 'opensinnohpass';
/** A roamer's escape (the controller runs it itself): the lowest priority, so it comes after the player's command. */
export const ESCAPE_MOVE = 'opensinnohescape';

/** Species records that are not Pokémon and never battle; any other of a ROM's must map to the sim's, or loading throws. */
const ROM_NOT_POKEMON = new Set(['SPECIES_NONE', 'SPECIES_EGG', 'SPECIES_BAD_EGG']);

/** Decomp names that Showdown's ids and aliases miss (ROM test: every ROM move maps). */
const MOVE_RENAMES: Record<string, string> = { SMELLING_SALT: 'smellingsalts' };

/** The pack ↔ sim id maps of one set of registries. */
export interface SimData {
  /**
   * A simulator battle bound to this pack's private dex. The first battle and the catching tutorial have no
   * critical hits (decomp BtlCmd_CalcCrit returns 1 for both); the tutorial's moves also never miss
   * (BattleControllerPlayer_CheckMoveHitAccuracy). `gameType` 'multi' (0.25.0): four sides, one battler each
   * (p1 the player, p2 and p4 the enemies, p3 the AI partner). 'doubles' (0.27.1): two sides with two out each
   * (trainer doubles, type 3; two enemy trainers in one sim side, type 19). `weather` is the field condition at entry, `terrain` the ground
   * underfoot (a `battleTerrains` id); `rules` are extra format callbacks (the controller's faint snapshot),
   * `frontier` a Battle Frontier battle.
   */
  createBattle(kind: BattleKind, gameType: SimGameType, options: Omit<ConstructorParameters<typeof Battle>[0], 'format' | 'formatid'>, extra?: { weather?: BattleWeather; terrain?: Id | null; rules?: object; frontier?: boolean }): Battle;
  /** The sim species (the forme for a form that has its own types or stats). */
  species(id: Id, form?: number): string;
  move(id: Id): string;
  /** The sim ids of mods' moves and items that do as another one does → that one's sim name. */
  behaves: ReadonlyMap<string, string>;
  /** The pack move behind a sim move id (protocol lines name moves by their sim name). */
  packMove(simName: string): Move;
  /** What the records ask for that battles do not do (each is logged once as a stub too). */
  gaps: readonly BattleGap[];
  ability(id: Id | null): string;
  /**
   * The sim item name, '' for none (ITEM_NONE is a record too). An item the sim lacks has an entry without an effect (`plainItem`); a logged stub
   * when its hold effect should do something in a battle (none of `OUTSIDE_SIM`).
   */
  item(id: Id | null): string;
  /** The pack item behind a sim item id (what a Pokémon holds after a battle). */
  packItem(simId: string): Id;
  /** Sim nature name with the same raised and lowered stats. */
  nature(up: string | null, down: string | null): string;
}

export type SimGameType = 'singles' | 'doubles' | 'multi';

/**
 * The owner of a sim Pokémon when one sim side holds two owners' parties (two enemy trainers against the player
 * alone, type 19: the enemy side holds both rosters). Absent for every other battle: a side is one owner.
 * Beat Up, Assist, Heal Bell and Aromatherapy scan the user's owner's party only (decomp BattleSystem_GetParty by
 * battler in TAG battles).
 */
export const simOwners = new WeakMap<object, number>();
const sameOwner = (a: object, b: object) => simOwners.get(a) === simOwners.get(b);

const built = new WeakMap<Registries, SimData>();
let mods = 0;

/**
 * A pack dex belongs to its registries and battles, not Showdown's process-wide mod directory.
 * The factory below supplies only this dex's formats. Parent-generation lookups stay shared.
 */
class PackDex extends Dex.ModdedDex {
  /** `tables`: the pack's own, already over gen 4's (the sim's `loadData` would join, and so make, every entry). */
  constructor(modid: string, gen4: typeof Dex, tables: Table<Table>) {
    super(modid);
    const data = { ...gen4.data, ...tables } as unknown as typeof gen4.data;
    Object.assign(this, { parentMod: gen4.currentMod, gen: gen4.gen, dataCache: Object.assign(data, { Types: data.TypeChart, Species: data.Pokedex }) });
  }
  override forFormat(): this { return this; }
  override mod(mod: string | undefined, modData?: Parameters<typeof Dex.mod>[1]): typeof Dex {
    if (mod === this.currentMod) return this;
    return super.mod(mod, modData);
  }
}

/**
 * Hold effects of items the sim's gen 4 lacks that act outside the battle engine: the controller applies
 * them (exp, prize money, friendship, escape) or the field does (encounters, evolution). Every ROM item the
 * sim lacks has one of these or none (ROM test).
 */
export const OUTSIDE_SIM = new Set(['NONE', 'EXP_SHARE', 'EXP_UP', 'MONEY_UP', 'FRIENDSHIP_UP', 'FLEE', 'ENCOUNTERS_DOWN', 'NO_EVOLVE']);

const STAT_KEYS = { hp: 'hp', attack: 'atk', defense: 'def', speed: 'spe', spAttack: 'spa', spDefense: 'spd' } as const;

export function simData(reg: Registries, log: StubLog): SimData {
  let data = built.get(reg);
  if (!data) built.set(reg, (data = build(reg, log)));
  return data;
}

/** Loads what these packs' battles need beside this module: nothing, or with mods the sim's data of later games. */
export const loadBattleData = async (reg: Registries): Promise<void> => (hasMods(reg) ? loadLaterGames() : undefined);

/** Everything the packs' moves, abilities, items and types ask of battles that these do not do, without a battle. */
export const battleGaps = (reg: Registries): readonly BattleGap[] => build(reg, { stub: () => {} }).gaps;

function build(reg: Registries, log: StubLog): SimData {
  if (lacksLaterGames() && hasMods(reg)) throw new Error('battle: these packs need the data of later games (loadBattleData)');
  const gen4 = Dex.forGen(4);
  const sim = gen4.data as unknown as Record<string, Table<{ num: number; baseSpecies?: string }>>;
  const types = simTypes(reg.types);
  const typeName = (id: Id) => types.get(id)!;
  const gaps: BattleGap[] = [];
  const stats = (s: Record<keyof typeof STAT_KEYS, number>) => Object.fromEntries(Object.entries(STAT_KEYS).map(([k, v]) => [v, s[k as keyof typeof STAT_KEYS]]));

  const fromRom = (id: Id) => ROM_NAMESPACES.has(nsOf(id));
  /** The sim's id for a ROM record no mod touched, which can wait until a battle asks for it. Undefined: deal with it now. */
  const plainId = (records: ReadonlyMap<Id, { id: Id }>, id: Id, table: string, name: string) => {
    if (!fromRom(id) || modded(records, id)) return undefined;
    const known = name in sim[table]! ? name : gen4.getAlias(name as never);
    return known && known in sim[table]! ? known : undefined;
  };
  const numberedId = (known: { exists: boolean; num: number; id: string }) => (known.exists && known.num > 0 ? known.id : undefined);
  const Pokedex: Record<string, unknown> = {};
  const speciesIds = new Map<Id, string>();
  /** `species#form` → the sim forme, for forms that are formes in the sim. */
  const formIds = new Map<string, string>();
  let customNum = 10000;
  const custom = (name: string, s: Pick<Species, 'types' | 'baseStats'>, weightkg: number) => ({ num: customNum++, name, types: [...new Set(s.types.map(typeName))], baseStats: stats(s.baseStats), abilities: { 0: 'No Ability' }, heightm: 1, weightkg, color: 'Gray', eggGroups: ['Undiscovered'] });
  /** The species still to be written over the sim's, by its id for them. */
  const waiting = new Map<string, Species>();
  const settle = (simId: string) => {
    const s = waiting.get(simId);
    if (s && waiting.delete(simId)) addSpecies(s);
  };
  const addSpecies = (s: Species) => {
    const known = gen4.species.get(toID(bare(s.id, 'SPECIES_')));
    const base = baseRecord(reg.species, s.id);
    const types = [...new Set(s.types.map(typeName))];
    if (known.exists && known.num > 0 && (base || !(Pokedex[known.id] || waiting.has(known.id)))) {
      Pokedex[known.id] = { inherit: true, baseStats: stats(s.baseStats), types };
      speciesIds.set(s.id, known.id);
      for (const f of s.forms ?? []) {
        // A form with its own types or stats is one of the sim's other formes: the one in the same place
        // (decomp form order), else the one with the same types (Arceus); a form like its base (cloaks,
        // seas, Unown) is the base species.
        const fTypes = [...new Set(f.types.map(typeName))];
        const was = [...new Set((base?.forms?.find((x) => x.form === f.form) ?? f).types.map(typeName))];
        const same = (t: readonly string[]) => t.length === was.length && t.every((x, i) => x === was[i]);
        const formes = (known.otherFormes ?? []).map((n) => gen4.species.get(n));
        const forme = (formes[f.form - 1] && same(formes[f.form - 1]!.types) ? formes[f.form - 1] : formes.find((x) => same(x.types))) ?? null;
        if (forme) {
          Pokedex[forme.id] = { inherit: true, baseStats: stats(f.baseStats), types: fTypes };
          formIds.set(`${s.id}#${f.form}`, forme.id);
        } else if (modded(reg.species, s.id)) {
          const id = toID(`${s.id}form${f.form}`);
          Pokedex[id] = custom(id, f, known.weightkg);
          formIds.set(`${s.id}#${f.form}`, id);
        } else if (!same(types) || JSON.stringify(f.baseStats) !== JSON.stringify(s.baseStats)) {
          if (fromRom(s.id)) throw new Error(`battle: the ROM form ${s.id} #${f.form} maps to no sim forme`);
          log.stub(`battle:form:${s.id}#${f.form}`, 'no sim forme with its types: it battles as the base species');
        }
      }
    } else if (fromRom(s.id)) {
      if (!ROM_NOT_POKEMON.has(bare(s.id, ''))) throw new Error(`battle: the ROM species ${s.id} maps to no sim species`);
    } else if (!base) {
      const weight = known.exists ? known.weightkg : (s.dex?.weight ?? 100) / 10;
      const id = toID(s.id);
      Pokedex[id] = custom(id, s, weight);
      speciesIds.set(s.id, id);
      for (const f of s.forms ?? []) {
        Pokedex[`${id}form${f.form}`] = custom(`${id}form${f.form}`, f, weight);
        formIds.set(`${s.id}#${f.form}`, `${id}form${f.form}`);
      }
    } else if (toID(s.name)) {
      const name = s.name.charAt(0) + s.name.slice(1).toLowerCase();
      Pokedex[toID(name)] = custom(name, s, 10);
      speciesIds.set(s.id, toID(name));
    }
  };
  for (const s of reg.species.values()) {
    const simId = plainId(reg.species, s.id, 'Pokedex', toID(bare(s.id, 'SPECIES_')));
    if (!simId) addSpecies(s);
    else {
      settle(simId);
      waiting.set(simId, s);
      speciesIds.set(s.id, simId);
    }
  }
  const speciesPatch = (simId: string) => {
    settle(simId);
    // A forme is written with its species.
    const base = sim.Pokedex![simId]?.baseSpecies;
    if (base) settle(toID(base));
    return Pokedex[simId] as object | undefined;
  };

  const Moves: Record<string, unknown> = {
    [PASS_MOVE]: {
      num: -1000,
      name: 'OpenSinnoh Pass',
      type: 'Normal',
      category: 'Status',
      basePower: 0,
      accuracy: true,
      pp: 1,
      noPPBoosts: true,
      priority: 6,
      target: 'self',
      // Not one Assist may call from an ally's slots while the slot is there.
      flags: { noassist: 1 },
      beforeTurnCallback(this: Battle, pokemon: SimPokemon) {
        if (!this.queue.cancelMove(pokemon)) throw new Error('battle: the pass move is not in the queue');
        endAction(pokemon);
        // Truant loafs by the turn number on the DS (Battler_CheckTruant), item turns included; the sim's loafing turn
        // follows the moves used, so a passed turn flips it.
        if (pokemon.hasAbility('truant') && !pokemon.removeVolatile('truant')) pokemon.addVolatile('truant');
      },
      onTryMove: () => {
        throw new Error('battle: the pass move ran (its before-turn callback cancels it)');
      },
    },
    [ESCAPE_MOVE]: { num: -1001, name: 'OpenSinnoh Escape', type: 'Normal', category: 'Status', basePower: 0, accuracy: true, pp: 1, noPPBoosts: true, priority: -8, target: 'self', flags: {}, onTryMove: () => null },
  };
  const moveIds = new Map<Id, string>();
  const packMoves = new Map<string, Move>();
  /** The base game's moves the sim knows (their records' numbers go over the sim's), and mods' own that need an entry of their own (with the sim move of that name, if taken). */
  const gameMoves = new Map<string, Id>();
  /** Every move with the numbers of its record, in the records' order: Metronome picks by the order of the dex. */
  const numbered = new Map<string, Move | null>([[PASS_MOVE, null], [ESCAPE_MOVE, null]]);
  const ownMoves: [move: Move, id: string, later: string | undefined][] = [];
  for (const m of reg.moves.values()) {
    const name = bare(m.id, 'MOVE_');
    const simId = MOVE_RENAMES[name] ?? toID(name);
    const known = plainId(reg.moves, m.id, 'Moves', simId) ?? numberedId(gen4.moves.get(simId));
    const own = !baseRecord(reg.moves, m.id);
    let id = known ?? '';
    if (known && !(own && packMoves.has(known))) {
      delete Moves[id];
      numbered.set(id, m);
      if (!own) gameMoves.set(id, m.id);
    } else {
      if (fromRom(m.id)) throw new Error(`battle: the ROM move ${m.id} maps to no sim move`);
      id = own ? toID(m.id) : toID(m.name);
      if (own) ownMoves.push([m, id, known]);
      else {
        Moves[id] = { num: -1 - moveIds.size, ...plainMove(m, types, gaps) };
        numbered.set(id, null);
      }
    }
    moveIds.set(m.id, id);
    packMoves.set(id, m);
  }

  // Decomp BtlCmd_TryPartyStatusRefresh: Heal Bell and Aromatherapy cure the user's party and its partner battler
  // in the field. With an AI partner (multi) the sim also cures the partner's whole party; this keeps the
  // partner's bench out (singles have no ally side: unchanged).
  type Ally = { isActive: boolean; hasAbility(a: string): boolean; cureStatus(silent: boolean): void; clearStatus(): void };
  type Team = { side: { pokemon: Ally[]; allySide: { active: Ally[] } | null } };
  const party = (target: Team, source: Ally) => [...target.side.pokemon, ...(target.side.allySide?.active ?? [])].filter((p) => sameOwner(p, source));
  Moves['healbell'] = {
    inherit: true,
    onHit(this: { add(...a: unknown[]): void; suppressingAbility(p: Ally): boolean }, target: Team, source: Ally) {
      this.add('-activate', source, 'move: Heal Bell');
      for (const ally of party(target, source)) {
        if (ally.hasAbility('soundproof') && !this.suppressingAbility(ally)) {
          if (ally.isActive) this.add('-immune', ally, '[from] ability: Soundproof');
          continue;
        }
        ally.cureStatus(true);
      }
    },
  };
  Moves['aromatherapy'] = {
    inherit: true,
    onHit(this: { add(...a: unknown[]): void }, target: Team, source: Ally) {
      this.add('-cureteam', source, '[from] move: Aromatherapy');
      for (const ally of party(target, source)) ally.clearStatus();
    },
  };
  // Beat Up and Assist as gen 4 has them, with the party scan kept to the user's owner (type 19; see simOwners).
  type Mon = { side: { pokemon: Mon[] }; fainted: boolean; status: string; moveSlots: { id: string }[]; volatiles: Record<string, unknown>; addVolatile(id: string): void };
  Moves['beatup'] = {
    inherit: true,
    onModifyMove(move: { type: string; category: string; allies?: Mon[]; multihit?: number }, pokemon: Mon) {
      pokemon.addVolatile('beatup');
      move.type = '???';
      move.category = 'Physical';
      move.allies = pokemon.side.pokemon.filter((ally) => !ally.fainted && !ally.status && sameOwner(ally, pokemon));
      move.multihit = move.allies.length;
    },
    condition: beatUpHits,
  };
  Moves['assist'] = {
    inherit: true,
    onHit(this: { dex: { moves: { get(id: string): { flags: Record<string, number> } } }; field: { pseudoWeather: Record<string, unknown> }; sample<T>(a: T[]): T; actions: { useMove(m: string, p: Mon): void } }, target: Mon) {
      const moves: string[] = [];
      for (const pokemon of target.side.pokemon) {
        if (pokemon === target || !sameOwner(pokemon, target)) continue;
        for (const slot of pokemon.moveSlots) {
          const move = this.dex.moves.get(slot.id);
          if (move.flags['noassist'] || (this.field.pseudoWeather['gravity'] && move.flags['gravity']) || (target.volatiles['healblock'] && move.flags['heal'])) continue;
          moves.push(slot.id);
        }
      }
      const pick = moves.length ? this.sample(moves) : '';
      if (!pick) return false;
      this.actions.useMove(pick, target);
    },
  };

  const simItem = (id: string) => (id === 'smokeball' ? { ...smokeball, id, exists: true } : gen4.items.get(id));
  const hasOwnItems = [...reg.items.keys()].some((id) => !baseRecord(reg.items, id));
  const readItems = () => {
    const ids = new Map<Id, string>();
    /** The pack item by its sim id. */
    const pack = new Map<string, Id>();
    /** Mods' items with a name another record has already: an entry of their own that does the same. */
    const own = new Map<string, string>();
    /** The items the sim lacks: held all the same (sim/items.ts). */
    const plain: Record<string, object> = {};
    const mails = new Set<string>();
    for (const i of reg.items.values()) {
      const name = toID(bare(i.id, 'ITEM_'));
      if (name === 'none') continue;
      const known = plainId(reg.items, i.id, 'Items', name) ?? numberedId(simItem(name));
      let id = known ?? name;
      if (pack.has(id) && !baseRecord(reg.items, i.id)) {
        id = toID(i.id);
        if (known) own.set(id, known);
      }
      if (!known) {
        plain[id] = plainItem(id, i, types);
        if (i.pocket === 'mail') mails.add(id);
      }
      ids.set(i.id, id);
      pack.set(id, i.id);
    }
    return { ids, pack, own, plain, mails };
  };
  let itemsRead: ReturnType<typeof readItems> | undefined;
  /** Every item paired with the sim's, once a battle first has one. */
  const items = () => (itemsRead ??= readItems());
  const ownItems = hasOwnItems ? items().own : new Map<string, string>();

  // Fog is a weather condition so the sim's Cloud Nine/Air Lock suppression applies to its hooks.
  const Conditions = {
    fog: {
      name: 'Fog', effectType: 'Weather',
      onModifyAccuracyPriority: 7.5,
      onModifyAccuracy(accuracy: number | true) {
        if (typeof accuracy === 'number') return Math.floor(accuracy * 6 / 10);
      },
      onBasePower(this: Battle, _power: number, _source: unknown, _target: unknown, move: { id: string }) {
        if (move.id === 'solarbeam') return this.chainModify(0.5);
      },
      onFieldStart(this: Battle) { this.add('-weather', 'Fog'); },
      onFieldResidualOrder: 1,
      onFieldResidual(this: Battle) { this.add('-weather', 'Fog', '[upkeep]'); },
      onFieldEnd(this: Battle) { this.add('-weather', 'none'); },
    },
  };
  const defog = later(() => gen4.moves.get('defog').onHit) as Exclude<NonNullable<ReturnType<typeof gen4.moves.get>['onHit']>, boolean>;
  Moves['defog'] = { inherit: true, onHit(this: Battle, ...args: Parameters<typeof defog>) {
    const result = defog.apply(this, args);
    if (this.field.weather === 'fog') {
      this.add('-message', 'opensinnoh-defog', args[1], 'Defog');
      this.field.clearWeather();
    }
    return result;
  } };
  const weatherBall = later(() => gen4.moves.get('weatherball').onModifyMove) as NonNullable<ReturnType<typeof gen4.moves.get>['onModifyMove']>;
  Moves['weatherball'] = { inherit: true, onModifyMove(this: Battle, ...args: Parameters<typeof weatherBall>) {
    weatherBall.apply(this, args);
    if (args[1].effectiveWeather() === 'fog') args[0].basePower *= 2;
  } };
  for (const id of ['moonlight', 'morningsun', 'synthesis']) Moves[id] = weatherHeal(later(() => gen4.moves.get(id).onHit) as never);
  // Only a hail that ends fails the move: over lasting hail it starts one (effect_script_0164; rain, sun and sand fail over both).
  Moves['hail'] = { inherit: true, onTry(this: Battle) {
    if (this.field.weather === 'hail' && !this.field.weatherState.duration) this.field.weather = '' as never;
  } };
  // Focus Energy comes along (decomp BtlCmd_CopyStatStages).
  const psychUp = later(() => gen4.moves.get('psychup').onHit) as typeof defog;
  Moves['psychup'] = { inherit: true, onHit(this: Battle, ...args: Parameters<typeof psychUp>) {
    const [target, source] = args;
    if (target.volatiles['focusenergy']) source.volatiles['focusenergy'] ??= this.initEffectState({ id: 'focusenergy', target: source });
    return psychUp.apply(this, args);
  } };

  const itemParents = {
    fling: later(() => gen4.moves.get('fling').onPrepareHit),
    knockoff: later(() => gen4.moves.get('knockoff').onAfterHit),
    stickybarb: later(() => (gen4.items.get('stickybarb') as { onHit?: unknown }).onHit),
  } as unknown as ItemParents;
  const pursuitPatch = pursuit(later(() => gen4.moves.get('pursuit').condition!.onBeforeSwitchOut) as never);
  const drawn = Object.fromEntries(['disable', 'encore'].map((id) => [id, drawnTurns(later(() => (gen4.moves.get(id).condition as { onStart: unknown }).onStart))]));
  for (const [id, patch] of Object.entries({ ...accuracyMoves, ...fleeMoves, ...hazards, ...terrainMoves, ...drawn, ...itemMoves(itemParents, (id) => items().mails.has(id)), substitute, wish, pursuit: pursuitPatch, sketch, torment })) Moves[id] = { ...(Moves[id] as object | undefined), ...patch };

  // The lines the sim keeps to itself (reasons.ts).
  const parents = {
    opposite: { attract: later(() => gen4.moves.get('attract').onTryImmunity), captivate: later(() => gen4.moves.get('captivate').onTryImmunity) },
    rage: later(() => gen4.moves.get('rage').condition!.onHit),
    forewarn: later(() => (gen4.abilities.get('forewarn') as { onStart?: unknown }).onStart),
  } as unknown as Parents;
  for (const [id, patch] of Object.entries(reasonMoves(parents))) Moves[id] = { ...(Moves[id] as object | undefined), ...patch };
  Object.assign(Conditions, reasonConditions, { lockedmove });

  /** What is written over the sim's move: the numbers of its record, and the DS's way of it. */
  const movePatch = (id: string) => {
    const m = numbered.get(id);
    return m ? { inherit: true, ...numbersOf(m, types), ...(Moves[id] as object | undefined) } : (Moves[id] as object | undefined);
  };
  // Last, so that a mod's move takes the DS's way of the move it behaves like.
  const mod = modMoves(reg.moves, gameMoves, movePatch, types, gaps);
  const modPatches: [id: string, patch: object][] = ownMoves.map(([m, id, later], i) => [id, { num: -2000 - i, ...mod.own(m, id, later) }]);
  for (const [id, m] of packMoves) if (modded(reg.moves, m.id) && gen4.moves.get(id).exists) modPatches.push([id, mod.changed(m, id)]);
  const write = ([id, patch]: [string, object]) => {
    Moves[id] = patch;
    if (numbered.has(id)) numbered.set(id, null);
  };
  modPatches.forEach(write);
  for (const [id, patch] of Object.entries(lentLocks(mod.behaves))) {
    const was = movePatch(id) as { condition?: object } | undefined;
    write([id, { ...was, ...patch, condition: { inherit: true, ...was?.condition, ...patch.condition } }]);
  }
  const chart = typeChart(reg.types, gaps);

  // The rows of one attacking type, in table order.
  let rows: Map<string, string[]> | undefined;
  const chartRow = (attacking: string, defending: string) => {
    rows ??= new Map([...reg.types.values()].map((t) => [toID(typeName(t.id)), t.matchups.map((m) => toID(typeName(m.type)))]));
    return rows.get(toID(attacking))?.indexOf(toID(defending)) ?? -1;
  };

  const cures = Object.fromEntries(CURES.map((id) => [id, cure(id, later(() => gen4.items.get(id).onEat) as Parameters<typeof cure>[1])]));
  const Items: Record<string, unknown> = { smokeball, ...cures, ...accuracyItems, ...damageItems, ...kingsRockItems(mod.kingsRock), ...itemItems(itemParents) };
  for (const [id, like] of ownItems) Items[id] = { ...sim.Items![like], ...(Items[like] as object | undefined), inherit: undefined, name: id };
  const Abilities: Record<string, unknown> = { ...accuracyAbilities, ...damageAbilities, ...itemAbilities, shedskin, skilllink, ...reasonAbilities(parents) };

  const modid = `gen4os${mods++}`;
  const over = (table: string, patches: Record<string, unknown>) => patchedTable(sim[table]!, () => Object.keys(patches), (id) => patches[id] as object | undefined);
  const scripts: Record<string, unknown> = battleScripts(gen4, chartRow, mod.behaves);
  const gen4Scripts = sim.Scripts as Record<string, unknown>;
  const dex = new PackDex(modid, gen4, {
    Scripts: { ...gen4Scripts, ...Object.fromEntries(Object.entries(scripts).map(([key, own]) => [key, typeof own === 'function' ? own : joined(gen4Scripts[key] as object, own as object)])) } as Table,
    ...(chart ? { TypeChart: over('TypeChart', chart) } : {}),
    Pokedex: patchedTable(sim.Pokedex!, () => [...speciesIds.values(), ...Object.keys(Pokedex)], speciesPatch),
    Moves: patchedTable(sim.Moves!, () => [...numbered.keys(), ...Object.keys(Moves)], movePatch),
    Conditions: over('Conditions', Conditions),
    Abilities: over('Abilities', Abilities),
    Items: patchedTable(sim.Items!, () => [...Object.keys(Items), ...Object.keys(items().plain)], (id) => (Items[id] ?? items().plain[id]) as object | undefined),
  });
  const formats = new Map<string, unknown>();
  const formatFor = (kind: BattleKind, gameType: SimGameType = 'singles', weather?: BattleWeather) => {
    const key = kind === 'first' || kind === 'tutorial' ? kind : 'normal';
    let f = formats.get(`${key} ${gameType} ${weather ?? 'clear'}`);
    if (!f) {
      const rules = {
        ...(weather ? { onBattleStart(this: Battle) {
          const source = this.p1.pokemon[0]!;
          if (weather === 'trickroom') this.field.addPseudoWeather('trickroom', source);
          else {
            this.field.setWeather(({ rain: 'raindance', sun: 'sunnyday', hail: 'hail', sandstorm: 'sandstorm', fog: 'fog' })[weather], source);
            // Field weather lasts until replaced, unlike a five-turn weather move.
            this.field.weatherState.duration = 0;
          }
        } } : {}),
        ...(key !== 'normal' ? { onCriticalHit: () => false } : {}),
        ...(key === 'tutorial' ? { onAccuracy: () => true } : {}),
      };
      f = new Dex.Format({ name: `OS ${modid} ${key}${gameType === 'singles' ? '' : ` ${gameType}`}${weather ? ` ${weather}` : ''}`, mod: modid, gameType, debug: true, ruleset: [], ...rules } as never);
      formats.set(`${key} ${gameType} ${weather ?? 'clear'}`, f);
    }
    return f;
  };

  const simAbility = (id: Id) => {
    const a = dex.abilities.get(toID(bare(reg.abilities.get(id)?.like ?? id, 'ABILITY_')));
    return a.exists && a.num > 0 ? a.name : null;
  };
  /** What an ability or item asks for in vain: known once it is looked up. */
  const abilityGap = (id: Id): BattleGap[] => (bare(id, 'ABILITY_') === 'NONE' || simAbility(id) ? [] : [{ registry: 'abilities', id, message: 'no ability of the game is like it (`like`): it has no effect in battle' }]);
  const itemGap = (id: Id): BattleGap[] => {
    const { holdEffect } = dexOf(reg).holdEffect(id);
    return OUTSIDE_SIM.has(holdEffect) || !items().plain[items().ids.get(id) ?? ''] ? [] : [{ registry: 'items', id, message: `held, its effect ${holdEffect} does nothing in battle` }];
  };
  /** Logs them, once a record: moves and types as the dex is built, abilities and items when a battle meets one. */
  const report = (found: readonly BattleGap[]) => {
    for (const g of found) log.stub(`battle:${g.registry}:${g.id}`, found.filter((x) => x.registry === g.registry && x.id === g.id).map((x) => x.message).join('; '));
  };
  report(gaps.filter((g) => g.registry === 'moves'));
  report(gaps.filter((g) => g.registry === 'types'));

  const behaves = new Map([...[...mod.behaves].map(([id, like]) => [id, gen4.moves.get(like).name] as const), ...[...ownItems].map(([id, like]) => [id, dex.items.get(like).name] as const)]);

  return {
    createBattle: (kind, gameType, options, { weather, terrain, rules, frontier = false } = {}) => {
      const format = formatFor(kind, gameType, weather);
      const battle = new Battle({ ...options, format: rules ? { ...(format as object), ...rules } : format } as ConstructorParameters<typeof Battle>[0], dex);
      settings.set(battle, { wild: kind !== 'trainer' && kind !== 'first', terrain: terrain ? bare(terrain, 'TERRAIN_') : null, frontier });
      return battle;
    },
    species(id, form = 0) {
      const s = speciesIds.get(id);
      if (!s) throw new Error(`battle: unknown species ${id}`);
      if (form) settle(s);
      return formIds.get(`${id}#${form}`) ?? s;
    },
    move(id) {
      const m = moveIds.get(id);
      if (!m) throw new Error(`battle: unknown move ${id}`);
      return m;
    },
    behaves,
    get gaps() {
      return [...gaps, ...[...reg.abilities.keys()].flatMap(abilityGap), ...[...reg.items.keys()].flatMap(itemGap)];
    },
    packMove(simName) {
      const m = packMoves.get(toID(simName));
      if (!m) throw new Error(`battle: the sim used ${simName}, which is no pack move`);
      return m;
    },
    ability(id) {
      if (!id) return 'No Ability';
      const name = simAbility(id);
      if (!name) report(abilityGap(id));
      return name ?? 'No Ability';
    },
    item(id) {
      if (!id || bare(id, 'ITEM_') === 'NONE') return '';
      const known = items().ids.get(id);
      if (!known) throw new Error(`battle: unknown item ${id}`);
      report(itemGap(id));
      return dex.items.get(known).name;
    },
    packItem(simId) {
      const id = items().pack.get(simId);
      if (!id) throw new Error(`battle: the sim item ${simId} is no pack item`);
      return id;
    },
    nature(up, down) {
      const plus = up && STAT_KEYS[up as keyof typeof STAT_KEYS];
      const minus = down && STAT_KEYS[down as keyof typeof STAT_KEYS];
      const n = dex.natures.all().find((x) => (plus && minus && plus !== minus ? x.plus === plus && x.minus === minus : !x.plus));
      if (!n) throw new Error(`battle: no sim nature for +${up} -${down}`);
      return n.name;
    },
  };
}

type Fn = (this: unknown, ...a: unknown[]) => unknown;
/** A handler of gen 4's that a patch runs, looked up when it runs: looking one up makes its entry. */
const later = (get: () => unknown): Fn => function (...args) {
  return (get() as Fn).apply(this, args);
};
type SpreadMove = ActiveMove & { openSinnohGone?: Set<SimPokemon> };

/** Endure and Focus Sash leave it 1 HP (Focus Band's roll comes later, so that one still counts as knocked out). */
const survives = (p: SimPokemon) => Boolean(p.volatiles['endure']) || (p.hp === p.maxhp && p.hasItem('focussash'));

/** The turn's end effects still to run, by battle, and those a pause put off. */
const endEffects = new WeakMap<Battle, { running: unknown[]; left?: unknown[] }>();
/**
 * Called as a Pokémon faints: the turn's end effects stop after the one that runs, and the rest come as an action of
 * their own, so experience can be paid between them (decomp CheckFieldConditions and CheckMonConditions ask AnyExpPayout
 * before each effect). Nothing happens outside the turn's end or after its last effect.
 */
export function pauseEndEffects(sim: Battle): void {
  const effects = endEffects.get(sim);
  if (!effects?.running.length) return;
  effects.left = effects.running.splice(0);
  sim.queue.unshift({ choice: 'residual' } as never);
}

/**
 * The sim's methods the DS does another way. Damage and move memory have their own files; here the order in which
 * battlers are dealt with, and doubles (docs/research/double-battles.md §5.2, §7.3):
 *
 * - The DS hits a spread move's targets one at a time, the fastest first (decomp LoopSpreadMoves by monSpeedOrder),
 *   and a target it has knocked out no longer counts for the next one's 3/4 (sim/damage.ts). The sim computes every
 *   target's damage first, so here each target's damage counts the battlers the earlier targets' damage will knock out.
 * - A normal move aimed at an ally that fainted before it moves goes at a random foe (decomp BattleSystem_Defender
 *   then BattleSystem_RandomOpponent); the sim keeps the fainted ally and the move has no target.
 * - At the end of a turn the DS finishes one battler's effects before the next one's, also when their speeds are
 *   equal (decomp CheckMonConditions); the sim would mix the effects of equally fast battlers.
 */
function battleScripts(gen4: unknown, chartRow: (attacking: string, defending: string) => number, behaves: ReadonlyMap<string, string>) {
  const parent = (gen4 as { data: { Scripts: { actions: Record<string, Fn> } } }).data.Scripts.actions;
  return {
    getTarget(this: Battle, pokemon: SimPokemon, move: string | ActiveMove, targetLoc: number, originalTarget?: SimPokemon) {
      const target = Battle.prototype.getTarget.call(this, pokemon, move, targetLoc, originalTarget);
      const range = this.dex.moves.get(move).target;
      if (target && target !== pokemon && target.fainted && target.isAlly(pokemon) && (range === 'normal' || range === 'any')) return this.getRandomTarget(pokemon, move);
      return target;
    },
    fieldEvent(this: Battle, event: string, targets?: SimPokemon[]) {
      if (event !== 'Residual') return Battle.prototype.fieldEvent.call(this, event, targets);
      const left = endEffects.get(this)?.left;
      if (!left) {
        const order = this.getAllActive();
        this.speedSort(order, (a, b) => b.speed - a.speed);
        // Speeds are whole numbers: this parts equal ones and keeps the rest in order.
        order.forEach((p, i) => (p.speed -= i / order.length));
      }
      // The event's first sort is of its effects: kept at hand to be paused, or those left by a pause in the order they had.
      this.speedSort = (list) => {
        delete (this as Partial<Battle>).speedSort;
        if (left) list.splice(0, list.length, ...left as typeof list);
        else this.speedSort(list);
        endEffects.set(this, { running: list });
      };
      Battle.prototype.fieldEvent.call(this, event, targets);
      if (!endEffects.get(this)!.left) endEffects.delete(this);
    },
    pokemon: {
      inherit: true,
      getMoveTargets(this: SimPokemon, move: ActiveMove, target: SimPokemon) {
        const all = SimPokemon.prototype.getMoveTargets.call(this, move, target);
        if (move.target === 'allAdjacent' || move.target === 'allAdjacentFoes') all.targets.sort((a, b) => b.speed - a.speed);
        return all;
      },
      getMoveData(this: SimPokemon, move: string | { id: string }) {
        const slot = SimPokemon.prototype.getMoveData.call(this, move as never);
        return slot ?? this.moveSlots.find((s) => behaves.get(s.id) === toID(typeof move === 'string' ? move : move.id)) ?? null;
      },
    },
    // Belly Drum has a line of its own for its boost. A line of fewer stages than the change was for, as the end was near,
    // says how many: they choose its words (decomp BtlCmd_ChangeStatStage).
    boost(this: Battle, ...args: Parameters<Battle['boost']>) {
      const from = this.log.length;
      const result = asLender(behaves, args[3] ?? this.effect, () => Battle.prototype.boost.apply(this, args));
      for (let i = from; i < this.log.length; i++) {
        const [, cmd, , stat, told] = this.log[i]!.split('|');
        const stages = Math.abs(args[0][stat as keyof typeof args[0]] ?? 0);
        if ((cmd === '-boost' || cmd === '-unboost') && told !== '0' && stages > Number(told)) this.log[i] += `|[stages] ${stages}`;
      }
      return result;
    },
    actions: {
      inherit: true,
      hitStepInvulnerabilityEvent(this: unknown, targets: SimPokemon[], source: SimPokemon, move: ActiveMove) {
        return asLender(behaves, move, () => parent.hitStepInvulnerabilityEvent!.call(this, targets, source, move));
      },
      getDamage(this: unknown, source: SimPokemon, target: SimPokemon, move: ActiveMove, ...rest: unknown[]) {
        const { getDamage } = Object.getPrototypeOf(this) as { getDamage: Fn };
        return asLender(behaves, move, () => getDamage.call(this, source, target, move, ...rest));
      },
      ...accuracyScripts(parent as never),
      ...rampageScripts,
      ...moveMemoryScripts({ ...parent, runSwitch: runSwitch as Fn }),
      ...damageScripts(chartRow),
      getSpreadDamage(this: unknown, damage: unknown[], targets: (SimPokemon | false | null)[], source: SimPokemon, move: SpreadMove, ...rest: unknown[]) {
        const { getSpreadDamage } = Object.getPrototypeOf(this) as { getSpreadDamage: Fn };
        move.openSinnohGone = new Set();
        for (const [i, t] of targets.entries()) {
          if (!t) continue;
          [damage[i]] = getSpreadDamage.call(this, [damage[i]], [t], source, move, ...rest) as unknown[];
          if (typeof damage[i] === 'number' && damage[i] as number >= t.hp && !survives(t)) move.openSinnohGone.add(t);
        }
        delete move.openSinnohGone;
        return damage;
      },
    },
  };
}

/** The sim set of one of our Pokémon (`name`: its nickname or species name); our stats are written over the sim's later. */
export function simSet(data: SimData, dex: MonDex, mon: Pokemon, name: string) {
  const nature = dex.nature(mon.pid);
  const s = (o: Record<string, number>) => ({ hp: o.hp!, atk: o.attack!, def: o.defense!, spa: o.spAttack!, spd: o.spDefense!, spe: o.speed! });
  const gender = monGender(dex, mon);
  return {
    name,
    species: data.species(mon.species, mon.form),
    item: data.item(mon.heldItem),
    ability: data.ability(mon.ability),
    moves: mon.moves.map((m) => data.move(m)),
    nature: data.nature(nature.up, nature.down),
    gender: gender === 'male' ? 'M' : gender === 'female' ? 'F' : 'N',
    evs: s(mon.evs),
    ivs: s(mon.ivs),
    level: mon.level,
    happiness: mon.friendship,
  };
}

/**
 * Gen 4 LCRNG as the sim's random source (decomp BattleSystem_RandNext: seed·0x41C64E6D + 0x6073, the top 16
 * bits). The sim scales a u32 into ranges, so the 16 bits sit in the high half.
 */
export class Lcrng {
  constructor(private seed: number) {
    this.seed >>>= 0;
  }

  /** The next 16-bit value (decomp BattleSystem_RandNext). */
  next16(): number {
    this.seed = (Math.imul(this.seed, 0x41c64e6d) + 0x6073) >>> 0;
    return this.seed >>> 16;
  }

  /** The sim's RNG interface. */
  next(): number {
    return (this.next16() << 16) >>> 0;
  }

  getSeed(): string {
    return `lcrng,${this.seed}`;
  }
}
