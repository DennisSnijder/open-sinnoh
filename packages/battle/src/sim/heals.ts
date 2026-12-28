/** What heals nobody still says so: the moves that heal by the weather, and a Wish that comes true (decomp subscript_recover_hp, subscript_wish_heal). */
import type { Battle, Pokemon } from '@pkmn/sim';

type Heal = (this: Battle, target: Pokemon, ...rest: never[]) => unknown;

/** Moonlight, Morning Sun and Synthesis (`parent`: gen 4's), which fog weakens too. */
export const weatherHeal = (parent: Heal) => ({
  inherit: true,
  onHit(this: Battle, target: Pokemon) {
    if (target.hp === target.maxhp) {
      this.add('-fail', target, 'heal');
      this.attrLastMove('[still]');
      return null;
    }
    if (!this.field.isWeather('fog')) return parent.call(this, target);
    this.heal(target.baseMaxhp / 4);
  },
});

export const wish = {
  inherit: true,
  condition: {
    inherit: true,
    onEnd(this: Battle, target: Pokemon) {
      if (target.fainted) return;
      const why = target.volatiles['healblock'] ? '[blocked]' : target.hp === target.maxhp ? '[full]' : '';
      if (!why) this.heal(target.baseMaxhp / 2, target, target);
      this.add('-heal', target, target.getHealth, '[from] move: Wish', `[wisher] ${(this.effectState as unknown as { source: Pokemon }).source.name}`, ...(why ? [why] : []));
    },
  },
};
