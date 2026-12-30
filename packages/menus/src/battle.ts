/**
 * The battle's bag and party (drawn by the bag and party views in their
 * `battle` mode): the `bag-select` and `party-select` apps a battle opens through the game. They read the
 * battle's own party and bag from the request (not the state, which the battle does not touch until it
 * ends) and return the pick; the battle validates it again and plays it.
 *
 * Bag (decomp battle_bag.c): the four battle pockets, HP/PP RESTORE, STATUS HEALERS, POKé BALLS, BATTLE
 * ITEMS, filled from the bag by each item's `battlePocket` bits in bag order (BattleBag_Init). A medicine
 * asks "Use on which Pokémon?" and is refused with "It won't have any effect." when it would do nothing
 * (core `medicineEffect`), after which A, B or a tap goes back to the bag (BattlePartyTask_UseItem: no selection,
 * TASK_STATE_EXIT; the bag reopens); a ball with the party and the PC full and a battle item that would do nothing
 * are refused in the bag. Party (decomp battle_party.c): a Pokémon's menu is SHIFT, SUMMARY and CHECK MOVES (the
 * summary, on its first page or its moves; nothing for an Egg). SHIFT refuses a fainted Pokémon, one in battle or an
 * Egg with the DS messages; after a faint the party cannot be cancelled. A one-move PP item (Ether, Leppa Berry) then
 * asks "Restore which move?" over the Pokémon's moves.
 */
import { maxPp, medicineEffect, type Bag, type Button, type Id } from '@opensinnoh/core';
import { dexOf, HAND_TICKS, type AppRequest, type BagView, type Item, type PartyView } from '@opensinnoh/contracts';
import { menuDialog, menuSe, type MenuContext } from './context.ts';
import { moveCursor, tapIndex, type Screen, type Step } from './stack.ts';
import { monName, slotView } from './party.ts';
import { summaryScreen } from './summary.ts';
import type { MenuKey } from './strings.ts';

type Input = { button: Button } | { tap: string };
type BagRequest = Extract<AppRequest, { app: 'bag-select' }>;
type PartyRequest = Extract<AppRequest, { app: 'party-select' }>;

/** decomp POCKET_*: the field pocket each battle pocket is drawn as (its icon and the bag picture). */
const POCKET_MEDICINE = 1;
const POCKET_BALLS = 2;
const POCKET_BATTLE_ITEMS = 6;
/** decomp BATTLE_POCKET_INDEX_* order, each with the battlePocket mask bits it collects (BattleBag_Init's sBattlePocketIndexes). */
const POCKETS: { bits: number; label: MenuKey[]; type: number }[] = [
  { bits: 4 | 16, label: ['battleBagHpPp', 'battleBagRestore'], type: POCKET_MEDICINE },
  { bits: 8, label: ['battleBagStatus', 'battleBagHealers'], type: POCKET_MEDICINE },
  { bits: 1, label: ['battleBagBalls'], type: POCKET_BALLS },
  { bits: 2, label: ['battleBagItems'], type: POCKET_BATTLE_ITEMS },
];
const BALLS = 1;
const BATTLE_ITEMS = 2;
/** decomp BATTLE_USE_CATEGORY_ESCAPING. */
const ESCAPE = 3;

/** The battle party's menu for a Pokémon (decomp BATTLE_POKEMON_SELECT_POKEMON_SCREEN_BUTTON_*). */
const ACTIONS: MenuKey[] = ['battlePartyShift', 'battlePartySummary', 'battlePartyMoves', 'partyContextCancel'];

const item = (ctx: MenuContext, id: Id): Item => {
  const rec = ctx.registries.items.get(id);
  if (!rec) throw new Error(`battle bag: unknown item ${id}`);
  return rec;
};

/** The items of one battle pocket, in bag order. */
function pocketItems(ctx: MenuContext, bag: Bag, bits: number): { item: Id; count: number }[] {
  return Object.values(bag)
    .flat()
    .filter((s) => s.count > 0 && item(ctx, s.item).battlePocket & bits);
}

export function battleBagScreen(ctx: MenuContext, req: BagRequest): Screen {
  let cursor = 0;
  const dialog = menuDialog(ctx, { anyTap: true });
  // The first opening shows a pocket with something in it: the DS opens on HP/PP RESTORE, empty while the bag has only balls.
  if (ctx.memory.battlePocket === null) {
    const first = POCKETS.findIndex((p) => pocketItems(ctx, req.bag, p.bits).length);
    if (first >= 0) ctx.memory.battlePocket = first;
  }
  const pocket = () => ctx.memory.battlePocket ?? 0;
  const rows = () => pocketItems(ctx, req.bag, POCKETS[pocket()]!.bits);
  const switchPocket = (p: number) => {
    ctx.memory.battlePocket = (p + POCKETS.length) % POCKETS.length;
    cursor = 0;
  };
  const select = (row: number): Step => {
    cursor = row;
    const slot = rows()[row];
    if (!slot) return { close: { app: 'bag-select', item: null, target: null } };
    const rec = item(ctx, slot.item);
    const done: Step = { close: { app: 'bag-select', item: rec.id, target: null } };
    if (rec.battlePocket & BALLS) {
      // Two wild Pokémon stand (a wild double with the partner): no ball (decomp BattleBag_Text_CantUseBallTwoPokemon).
      if (req.twoWild) return dialog.say(ctx.text.print('battleBagTwoWild'));
      // It is out of reach or behind its Substitute: two texts with the same words (decomp BattleBag_Text_CantUseBallPokemonHidden, …Substituted).
      if (req.noEffect.includes(rec.id)) return dialog.say(ctx.text.print('battleBagUnseen'));
      return req.noRoomForBall ? dialog.say(ctx.text.print('battleBagNoRoom')) : done;
    }
    // Decomp battle_bag.c: a trainer's battle cannot be left.
    if (rec.battleUse === ESCAPE) return req.noEffect.includes(rec.id) ? dialog.say(ctx.text.print('bagCantDoThat', ctx.state.names.player)) : done;
    if (rec.battlePocket & BATTLE_ITEMS) {
      return req.noEffect.includes(rec.id) ? dialog.say(ctx.text.print('battleBagNoUse')) : done;
    }
    return { push: battlePartyScreen(ctx, { app: 'party-select', mode: 'battle', party: req.party, active: req.active, forced: false }, rec, req.conditions) };
  };
  return {
    view(): BagView {
      const list = rows().map((s) => ({ item: s.item, label: item(ctx, s.item).name, count: `${ctx.text.t('bagCountX')}${s.count}`, registered: false }));
      const selected = list[cursor];
      return {
        app: 'bag',
        title: ctx.text.t('startBag'),
        pockets: POCKETS.map((p) => p.label.map((k) => ctx.text.t(k)).join(' ')),
        pocketTypes: POCKETS.map((p) => p.type),
        pocket: pocket(),
        rows: list,
        cancel: ctx.text.t('bagCancel'),
        cursor,
        description: selected ? ctx.text.text(item(ctx, selected.item).description) : '',
        mode: 'battle',
        message: dialog.message(),
        menu: null,
        quantity: null,
        yesNo: null,
      };
    },
    dialog,
    input(i: Input): Step {
      if (dialog.active) return dialog.input(i);
      if ('tap' in i) {
        if (i.tap === 'cancel' || i.tap === 'back') return select(rows().length);
        if (i.tap === 'prev' || i.tap === 'next') return void switchPocket(pocket() + (i.tap === 'prev' ? -1 : 1));
        const p = tapIndex(i.tap, 'pocket');
        if (p !== null && p >= 0 && p < POCKETS.length) return void switchPocket(p);
        const n = tapIndex(i.tap, 'row');
        return n !== null && n >= 0 && n < rows().length ? select(n) : undefined;
      }
      const b = i.button;
      if (b === 'left' || b === 'l') switchPocket(pocket() - 1);
      else if (b === 'right' || b === 'r') switchPocket(pocket() + 1);
      else if (b === 'up' || b === 'down') cursor = moveCursor(cursor, rows().length + 1, 1, b);
      else if (b === 'a') return select(cursor);
      else if (b === 'b') return select(rows().length);
      return;
    },
  };
}

/** SEQ_SE_DP_DECIDE. */
const SE_DECIDE = 1501;
/** What the lesson's hand presses: the Poké Balls' pocket, the first ball, USE. */
const LESSON_PRESSES = ['pocket:2', 'row:0', 'menu:0'] as const;

/**
 * The catching lesson's bag (decomp BattleBagTask_CatchTutorial): the player only watches the hand press its buttons. The
 * DS asks USE on a screen of its own, here the bag's action window.
 */
export function lessonBagScreen(ctx: MenuContext, req: BagRequest): Screen {
  // The pocket the player's own battle bag opens on stays theirs.
  const bag = battleBagScreen({ ...ctx, memory: { ...ctx.memory, battlePocket: 0 } }, req);
  let press = 0;
  // The tick the bag opens on shows the hand already.
  let age = 1;
  let from = ctx.state.tick;
  return {
    view(): BagView {
      const view = bag.view() as BagView;
      const menu = press === 2 ? { entries: [{ label: ctx.text.t('bagUse') }, { label: ctx.text.t('bagCancel') }], cursor: 0 } : null;
      return { ...view, menu, hand: { on: LESSON_PRESSES[press]!, from } };
    },
    tick(): Step {
      age++;
      if (age === HAND_TICKS.press) menuSe(ctx, SE_DECIDE);
      if (age < HAND_TICKS.gone) return;
      const on = LESSON_PRESSES[press]!;
      if (on === 'menu:0') return bag.input({ tap: 'row:0' });
      if (on === 'pocket:2') bag.input({ tap: on });
      press++;
      age = 1;
      from = ctx.state.tick;
      return;
    },
    input: () => undefined,
  };
}

/**
 * The battle party: a Pokémon's menu, SHIFT sending it in (`party-select`), or with `medicine` choose who gets it ("Use on
 * which Pokémon?"; B goes back to the bag).
 */
export function battlePartyScreen(ctx: MenuContext, req: PartyRequest, medicine?: Item, conditions: BagRequest['conditions'] = []): Screen {
  let cursor = Math.min(req.active, req.party.length - 1);
  const dialog = menuDialog(ctx, { anyTap: true });
  /** The menu of the Pokémon picked (TASK_STATE_SELECT_POKEMON_SCREEN), its cursor. */
  let picked: { slot: number; cursor: number } | null = null;
  /** A one-move PP item's move list for the picked Pokémon (decomp battle_party.c "Restore which move?"). */
  let moves: { slot: number; cursor: number } | null = null;
  const cancelable = !req.forced;
  const stops = () => req.party.length + (cancelable ? 1 : 0);
  const cancel = (): Step => (!cancelable ? undefined : medicine ? 'pop' : { close: { app: 'party-select', slot: null } });
  /** A medicine's refusal goes back to the bag. */
  const refuse = (): Step => dialog.say(ctx.text.print('battlePartyNoEffect'), () => 'pop');
  const select = (slot: number): Step => {
    cursor = slot;
    const mon = req.party[slot];
    if (!mon) return cancel();
    if (medicine) {
      const use = medicine.partyUse;
      if (use?.flags.includes('ppRestore') && !mon.isEgg) {
        moves = { slot, cursor: 0 };
        return;
      }
      if (!use || !medicineEffect(dexOf(ctx.registries), mon, use, undefined, conditions.find((c) => c.slot === slot)?.has)) return refuse();
      return { close: { app: 'bag-select', item: medicine.id, target: slot } };
    }
    picked = { slot, cursor: 0 };
    return;
  };
  /**
   * Decomp CheckCanSwitchPokemon, in its order. In a double the player commands alone, the other battler's Pokémon is in
   * battle too and the first command's pick is taken (partnerPokemonPartySlot, doubleBattleFirstSelectedPartySlot); a
   * trapped Pokémon can't be switched out at all (its last check).
   */
  const shift = (slot: number): Step => {
    const mon = req.party[slot]!;
    const name = monName(ctx, mon);
    if (mon.hp === 0) return dialog.say(ctx.text.print('battlePartyFainted', name));
    if (slot === req.active || slot === req.inBattle) return dialog.say(ctx.text.print('battlePartyInBattle', name));
    if (mon.isEgg) return dialog.say(ctx.text.print('battlePartyEgg'));
    if (slot === req.selected) return dialog.say(ctx.text.print('battlePartySelected', name));
    if (req.trapped) return dialog.say(ctx.text.print('battlePartyTrapped', monName(ctx, req.party[req.active]!)));
    return { close: { app: 'party-select', slot } };
  };
  const summary = (page: 'info' | 'moves'): Step => {
    const p = picked!;
    if (req.party[p.slot]!.isEgg) return;
    return { push: summaryScreen(ctx, { party: () => req.party, slot: p.slot, mode: { kind: 'battle', page, shown: (slot) => ((p.slot = slot), (cursor = slot)) } }) };
  };
  /** SHIFT, SUMMARY, CHECK MOVES, CANCEL. */
  const pickAction = (index: number): Step => {
    picked!.cursor = index;
    if (index === 0) return shift(picked!.slot);
    if (index === 1) return summary('info');
    if (index === 2) return summary('moves');
    picked = null;
    return;
  };
  /** The move picked for a one-move PP item: refused when its PP is full. */
  const pickMove = (index: number): Step => {
    const m = moves!;
    if (index >= req.party[m.slot]!.moves.length) {
      moves = null;
      return;
    }
    m.cursor = index;
    if (!medicineEffect(dexOf(ctx.registries), req.party[m.slot]!, medicine!.partyUse!, index)) {
      moves = null;
      return refuse();
    }
    return { close: { app: 'bag-select', item: medicine!.id, target: m.slot, move: index } };
  };
  const menuView = (): PartyView['menu'] => {
    if (picked) return { entries: ACTIONS.map((k) => ({ label: ctx.text.t(k) })), cursor: picked.cursor };
    if (!moves) return null;
    const mon = req.party[moves.slot]!;
    const dex = dexOf(ctx.registries);
    const entries = mon.moves.map((id, i) => ({ label: ctx.registries.moves.get(id)!.name, right: `${mon.pp[i]}/${maxPp(dex.move(id).pp, mon.ppUps[i] ?? 0)}` }));
    return { entries: [...entries, { label: ctx.text.t('partyContextCancel') }], cursor: moves.cursor };
  };
  return {
    view(): PartyView {
      const prompt = ctx.text.t(moves ? 'partyRestoreWhichMove' : medicine ? 'battlePartyUseOn' : 'battlePartyChoose');
      return {
        app: 'party',
        title: ctx.text.t('startPokemon'),
        mode: 'battle',
        slots: Array.from({ length: 6 }, (_, i) => (req.party[i] ? slotView(ctx, req.party[i]!) : null)),
        prompt,
        cancel: cancelable ? ctx.text.t('partyCancel') : '',
        cursor: cursor === req.party.length ? 6 : cursor,
        moving: null,
        notes: [null, null, null, null, null, null],
        menu: dialog.active ? null : menuView(),
        // The DS prints a refusal in its error window (BATTLE_PARTY_MESSAGE_BOX_ERROR, 27 × 4 tiles: two lines), not the
        // one-line prompt, and waits for A, B or a tap (BattlePartyTask_AwaitingInput): a send-in refusal goes back to the
        // pick, a medicine's to the bag.
        message: dialog.message(),
        yesNo: null,
      };
    },
    dialog,
    input(i: Input): Step {
      if (dialog.active) return dialog.input(i);
      const menu = picked ?? moves;
      if (menu) {
        const count = picked ? ACTIONS.length : req.party[menu.slot]!.moves.length + 1;
        const pick = picked ? pickAction : pickMove;
        if ('tap' in i) {
          if (i.tap === 'back') return pick(count - 1);
          const n = tapIndex(i.tap, 'menu');
          return n !== null && n >= 0 && n < count ? pick(n) : undefined;
        }
        if (i.button === 'up' || i.button === 'down') menu.cursor = moveCursor(menu.cursor, count, 1, i.button);
        else if (i.button === 'a') return pick(menu.cursor);
        else if (i.button === 'b') return pick(count - 1);
        return;
      }
      if ('tap' in i) {
        if (i.tap === 'cancel' || i.tap === 'back') return cancel();
        const n = tapIndex(i.tap, 'slot');
        return n !== null && n >= 0 && n < req.party.length ? select(n) : undefined;
      }
      const b = i.button;
      if (b === 'up' || b === 'down' || b === 'left' || b === 'right') cursor = moveCursor(cursor, stops(), 2, b);
      else if (b === 'a') return select(cursor);
      else if (b === 'b') return cancel();
      return;
    },
  };
}
