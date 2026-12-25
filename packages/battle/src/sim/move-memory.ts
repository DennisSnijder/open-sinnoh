/**
 * What the DS remembers of each battler's moves, for the trainer AI and Torment. The sim keeps other histories: its
 * `lastMove` outlasts a turn lost to sleep, and its `attackedBy` holds damage from earlier turns.
 */
import type { ActiveMove, Battle, Pokemon } from '@pkmn/sim';

export interface MoveMemory {
  /** movePrevByBattler: the move of its last move turn (a miss counts), '' when something stopped it from moving. */
  previous: string;
  /**
   * moveHit and moveHitBattler: the last move used on it since its own last action, status moves and misses included
   * (decomp UpdateFlagsWhenHit; ClearFlags forgets the acting battler's at the end of its action).
   */
  hit: { move: string; source: Pokemon } | null;
}

const NOTHING: MoveMemory = { previous: '', hit: null };
const memories = new WeakMap<Pokemon, MoveMemory>();

export const moveMemory = (p: Pokemon): MoveMemory => memories.get(p) ?? NOTHING;
const remember = (p: Pokemon, change: Partial<MoveMemory>) => memories.set(p, { ...moveMemory(p), ...change });
/** The battler ended its action. */
export const endAction = (p: Pokemon) => remember(p, { hit: null });

/** Torment refuses movePrevByBattler (decomp CheckInvalidMoves): after a turn lost to sleep or a recharge, none. */
export const torment = {
  inherit: true,
  condition: {
    inherit: true,
    onDisableMove(pokemon: Pokemon) {
      const { previous } = moveMemory(pokemon);
      if (previous && previous !== 'struggle') pokemon.disableMove(previous);
    },
  },
};

/**
 * Decomp BtlCmd_TrySketch: the target's last move in Sketch's own slot, for good, with the PP it comes with. The slot is
 * a base slot, so the controller takes it to the party; a Pokémon that has transformed cannot.
 */
export const sketch = {
  inherit: true,
  onHit(this: Battle, target: Pokemon, source: Pokemon) {
    const last = target.lastMove;
    const slot = source.moves.indexOf('sketch');
    if (source.transformed || target.volatiles['substitute'] || !last || slot < 0) return false;
    const move = this.dex.moves.get(last.id);
    if (move.flags['nosketch'] || source.moves.includes(move.id)) return false;
    source.moveSlots[slot] = source.baseMoveSlots[slot] = { move: move.name, id: move.id, pp: move.pp, maxpp: move.pp, target: move.target, disabled: false, used: false };
    this.add('-activate', source, 'move: Sketch', move.name);
  },
};

type Fn = (this: unknown, ...a: unknown[]) => unknown;

/** The sim's action methods that change the memory (`parent`: gen 4's). */
export function moveMemoryScripts(parent: Record<string, Fn>) {
  const used = (targets: Pokemon[], source: Pokemon, move: ActiveMove) => {
    for (const t of targets) if (t !== source) remember(t, { hit: { move: move.id, source } });
  };
  const base = (self: unknown) => Object.getPrototypeOf(self) as Record<string, Fn>;
  return {
    runSwitch(this: unknown, pokemon: Pokemon) {
      memories.delete(pokemon);
      return parent.runSwitch!.call(this, pokemon);
    },
    runMove(this: unknown, move: unknown, pokemon: Pokemon, ...rest: unknown[]) {
      remember(pokemon, { previous: '' });
      base(this).runMove!.call(this, move, pokemon, ...rest);
      endAction(pokemon);
    },
    useMove(this: unknown, move: string | { id: string }, pokemon: Pokemon, ...rest: unknown[]) {
      // The outermost move of the turn: a move called by another (Metronome) leaves its caller's name.
      if (!moveMemory(pokemon).previous) remember(pokemon, { previous: typeof move === 'string' ? move : move.id });
      return base(this).useMove!.call(this, move, pokemon, ...rest);
    },
    trySpreadMoveHit(this: unknown, targets: Pokemon[], source: Pokemon, move: ActiveMove, ...rest: unknown[]) {
      used(targets, source, move);
      return base(this).trySpreadMoveHit!.call(this, targets, source, move, ...rest);
    },
    tryMoveHit(this: unknown, target: Pokemon | Pokemon[], source: Pokemon, move: ActiveMove) {
      if (move.target === 'foeSide') used([target].flat(), source, move);
      return base(this).tryMoveHit!.call(this, target, source, move);
    },
  };
}
