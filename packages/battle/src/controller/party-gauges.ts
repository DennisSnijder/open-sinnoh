/**
 * The rows of Poké Balls the battle shows (party-gauge.ts): both sides' at a trainer battle's start, one before a
 * Pokémon is replaced. They move beside the battle's script; what each ball shows is the party in its battle order.
 */
import type { BattleView } from '@opensinnoh/contracts';
import type { Pokemon } from '@opensinnoh/core';
import { PartyGauge, type PartyGaugeInput, type PartyGaugeSlot } from '../party-gauge.ts';
import type { Side, Team } from './host.ts';

export interface PartyGaugesHost {
  readonly teams: readonly Team[];
  readonly battlers: readonly Side[];
  readonly doubles: boolean;
  engineSe(n: number, side: Side): void;
}

export class PartyGauges {
  private readonly rows = new Map<PartyGaugeInput['side'], PartyGauge>();
  /** Each party's slots in battle order (decomp partyOrder): a Pokémon that comes in trades places with the one it replaces. */
  private readonly orders = new Map<Pokemon[], number[]>();

  /** `bothParties`: the battlers whose row shows their own three and their partner's three. */
  constructor(
    private readonly host: PartyGaugesHost,
    private readonly bothParties: (battler: number) => boolean,
  ) {
    for (const team of host.teams) this.orders.set(team.party, team.party.map((_, i) => i));
    for (const b of host.teams.keys()) this.cameIn(b);
  }

  /** Battler `b`'s Pokémon came in (decomp BattleSystem_SwitchSlots): a shared party's second battler has its second place. */
  cameIn(b: number): void {
    const team = this.host.teams[b]!;
    const order = this.orders.get(team.party)!;
    const to = b >= 2 && this.host.teams[b - 2]!.party === team.party ? 1 : 0;
    const from = order.indexOf(team.active);
    [order[to], order[from]] = [order[from]!, order[to]!];
  }

  /** Shows battler `b`'s row (decomp Task_ShowPartyGauge). */
  show(b: number, type: PartyGaugeInput['type']): void {
    const side = b & 1 ? 'enemy' : 'player';
    const slots = new Array<PartyGaugeSlot>(6).fill('none');
    const fill = (battler: number, at: number) => {
      for (const [i, s] of this.slots(this.host.teams[battler]!).entries()) if (at + i < slots.length) slots[at + i] = s;
    };
    if (this.bothParties(b)) {
      fill(b & 1, 0);
      fill((b & 1) + 2, 3);
    } else fill(b, 0);
    const sound = (n: number) => this.host.engineSe(n, this.host.battlers[b]!);
    this.rows.set(side, new PartyGauge({ side, type, slots, sound, high: type === 'switch' && this.host.doubles && b === 1 }));
  }

  /** A side's row, if it has one, starts its way out. */
  hide(b: number): void {
    this.rows.get(b & 1 ? 'enemy' : 'player')?.hide();
  }

  /** Waits until no row moves. */
  *rest(): Generator<void, void, void> {
    while ([...this.rows.values()].some((g) => g.busy)) yield;
  }

  tick(): void {
    for (const [side, gauge] of this.rows) {
      gauge.tick();
      if (gauge.gone) this.rows.delete(side);
    }
  }

  /** The view's `partyGauges`: absent while none is up. */
  view(): Pick<BattleView, 'partyGauges'> {
    return this.rows.size ? { partyGauges: [...this.rows.values()].map((g) => g.view) } : {};
  }

  /** decomp PartyGaugeData_Fill: as the battle has told it so far for those out, and no eggs. */
  private slots(team: Team): PartyGaugeSlot[] {
    return this.orders.get(team.party)!.filter((i) => team.sims[i]).map((i) => {
      const out = this.host.battlers.find((b) => this.host.teams[b.id]!.party === team.party && this.host.teams[b.id]!.active === i);
      const sim = team.sims[i]!;
      if ((out ? out.view.hp : sim.hp) === 0) return 'fainted';
      return (out ? out.view.status !== 'none' : sim.status) ? 'status' : 'alive';
    });
  }
}
