/** Teleport, Roar and Whirlwind: they end a wild battle, and Roar and Whirlwind may fail on a higher level. */
import type { Battle, Pokemon } from '@pkmn/sim';
import { setting } from './setting.ts';

/** A log line: the move ended the battle. The Pokémon that left it, then the move's id. */
export const FLED = '-opensinnohfled';
/** The moves that force their target out. They pull no `forceSwitch` in the sim: `drive` flags the target itself. */
export const FORCE_OUT = new Set(['roar', 'whirlwind']);

/** The sim's gen 4 has no Smoke Ball; what it does is `trapper`'s and the controller's (RUN). */
export const smokeball = { name: 'Smoke Ball', num: 228, gen: 2, fling: { basePower: 30 } };

/**
 * Decomp Battler_IsTrappedMsg: what keeps a battler in a battle it would flee, the Pokémon whose ability does or
 * 'bound' by a move, or null. Unlike a switch, Shed Shell does not help; a Smoke Ball and Run Away do.
 */
export function trapper(mon: Pokemon): Pokemon | 'bound' | null {
  if (mon.hasItem('smokeball') || mon.hasAbility('runaway')) return null;
  const foes = mon.foes();
  // Shadow Tag of any other battler, the ally's too; the others only from across the field.
  const by =
    (!mon.hasAbility('shadowtag') && [...foes, ...mon.allies()].find((p) => p.hasAbility('shadowtag'))) ||
    (mon.isGrounded() && foes.find((p) => p.hasAbility('arenatrap'))) ||
    (mon.hasType('Steel') && foes.find((p) => p.hasAbility('magnetpull')));
  if (by) return by;
  return mon.volatiles['trapped'] || mon.volatiles['partiallytrapped'] || mon.volatiles['ingrain'] ? 'bound' : null;
}

/** The battle is over: nothing of the turn is left, its end effects neither (decomp BATTLE_RESULT_PLAYER_FLED). */
function flee(battle: Battle, mon: Pokemon, move: string): void {
  battle.add(FLED, mon, move);
  battle.queue.clear();
}

/** The two wild Pokémon against the player and a partner stay, whatever the move (BATTLE_TYPE_AI_PARTNER). */
const stays = (battle: Battle) => !setting(battle).wild || battle.gameType !== 'singles';

/** Decomp BattleSystem_CanWhirlwind: a higher level may stand its ground, one draw. */
function overpowers(battle: Battle, user: Pokemon, target: Pokemon): boolean {
  if (user.level >= target.level) return true;
  const roll = (((battle.random(0x10000) & 0xff) * (user.level + target.level)) >> 8) + 1;
  return roll > target.level >> 2;
}

/** Decomp subscript_force_target_to_switch_or_flee, BtlCmd_TryWhirlwind. */
const drive = {
  inherit: true,
  forceSwitch: false,
  onHit(this: Battle, target: Pokemon, user: Pokemon, move: { id: string }) {
    // Suction Cups and Ingrain say so themselves.
    if (!this.runEvent('DragOut', target, user, move as never)) return null;
    const { wild } = setting(this);
    if (wild ? stays(this) : !this.canSwitch(target.side)) return false;
    if (!overpowers(this, user, target)) return false;
    if (!wild) {
      target.forceSwitchFlag = true;
      return;
    }
    if (target.hasAbility('naturalcure')) target.clearStatus();
    flee(this, target, move.id);
  },
};

export const fleeMoves = {
  // Decomp effect_script_0153, subscript_teleport.
  teleport: {
    inherit: true,
    onTry: undefined,
    onHit(this: Battle, user: Pokemon, _source: Pokemon, move: { id: string }) {
      if (stays(this) || trapper(user)) return false;
      flee(this, user, move.id);
    },
  },
  roar: drive,
  whirlwind: drive,
};
