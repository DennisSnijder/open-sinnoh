/**
 * The Cheats page's changes to the game (contracts `CheatTap`): it is a page of Options, whose taps carry them, so a
 * recording has them in its place. Only what the player asked for is done here; what a cheat does while it is on is in
 * the world, the battle and the game, which read `GameState.cheats`.
 */
import { heal } from '@opensinnoh/core';
import { CHEAT_ITEMS_MAX, cheatItem, cheatsPaused, dexOf, giveItem, MONEY_MAX, readCheatTap, type Cheats, type CheatTap } from '@opensinnoh/contracts';
import { menuSe, type MenuContext } from './context.ts';
import type { Step } from './stack.ts';

/** Does what a `cheat:` tap asks; nothing when it cannot be done now (the page does not offer it then). */
export function cheat(ctx: MenuContext, tap: string): Step {
  const asked = readCheatTap(tap);
  if (!asked || cheatsPaused(ctx.state)) return;
  if (!done(ctx, asked)) return;
  menuSe(ctx, 1500);
  // Every menu closes, and the game leaves (AppHost.goToLastCenter).
  if (asked.do === 'center') return { close: { app: 'start-menu' } };
}

function done({ state, registries, host }: MenuContext, asked: CheatTap): boolean {
  if (asked.do === 'on') {
    state.cheats = { ...(state.cheats ?? { since: host.clock().date }), on: true };
    return true;
  }
  const cheats: Cheats | undefined = state.cheats;
  if (!cheats?.on) return false;
  switch (asked.do) {
    case 'off':
      cheats.on = false;
      return true;
    case 'set':
      if (asked.on) cheats[asked.key] = true;
      else delete cheats[asked.key];
      return true;
    case 'exp':
      if (asked.times === 1) delete cheats.exp;
      else cheats.exp = asked.times;
      return true;
    case 'heal':
      for (const mon of state.party) heal(dexOf(registries), mon);
      return true;
    case 'money':
      state.money = Math.min(MONEY_MAX, state.money + asked.amount);
      return true;
    case 'item': {
      const item = registries.items.get(asked.item);
      return !!item && cheatItem(item) && asked.count >= 1 && asked.count <= CHEAT_ITEMS_MAX && giveItem(state, registries, item.id, asked.count);
    }
    case 'center':
      if (host.lastCenterCheck?.() !== null) return false;
      host.goToLastCenter!();
      return true;
  }
}
