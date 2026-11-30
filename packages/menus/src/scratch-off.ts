/**
 * The Battle Frontier's Scratch-Off Cards app (decomp applications/scratch_off_cards): services `ScratchOffGame` runs the
 * rules and their timing frame by frame; this screen feeds it the frame's input, plays its sounds and hands back the
 * three cards' prizes when it closes.
 * - Touch is the DS's: `card:<n>` picks a card, `scratch:<x>,<y>` is the stylus on the card (DS px) until
 *   `scratch-up`, `skip` is NEXT CARD (CANCEL on the last card), `yes` / `no` answer "Stop scratching this card?".
 * - Keys (our addition: the DS app is touch only): ← → and A pick a card; the d-pad moves over the cells and A held
 *   scratches the one under the cursor; B is NEXT CARD / CANCEL; ↑ ↓ and A (B for NO) answer the question.
 */
import { newGameRecord, type InputFrame, type ScratchOffRequest, type ScratchOffView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { ScratchOffGame, SCRATCH_SE } from '@opensinnoh/services';
import { menuSe, type MenuContext } from './context.ts';
import type { Screen, Step } from './stack.ts';

const T = (name: string) => `ScratchOffCardsApp_Text_${name}`;

export function scratchOffScreen(ctx: MenuContext, request: ScratchOffRequest): Screen {
  const tables = newGameRecord(ctx.registries).scratchOff;
  if (!tables) throw new Error('scratch-off: the packs have no Scratch-Off Card prizes (NewGame.scratchOff)');
  const game = new ScratchOffGame(tables, request.seed);
  const t = ctx.text;
  let stylus: { x: number; y: number } | null = null;
  const itemName = (id: Id) => {
    const item = ctx.registries.items.get(id);
    if (!item) throw new Error(`scratch-off: no item ${id}`);
    return item.name;
  };
  const se = (name: keyof typeof SCRATCH_SE) => SCRATCH_SE[name];
  const stopSe = (source: number) => {
    const seq = [...ctx.registries.sequences.values()].find((q) => q.sourceIndex === source);
    if (seq) ctx.host.sound?.stopSe(seq.id);
  };

  return {
    view(): ScratchOffView {
      const g = game;
      const n = String(g.card + 1);
      let message: string | null = null;
      if (g.phase === 'deal' || g.phase === 'pick') message = t.message(T('SelectCard'), n);
      else if (g.phase === 'start') message = t.message(T('StartCard'), n);
      else if (g.phase === 'lose') message = t.message(T('TooBad'));
      return {
        app: 'scratch-off',
        tick: g.tick,
        fade: g.fade(),
        phase: g.phase,
        t: g.t,
        card: g.card,
        picks: [...g.picks],
        cursor: g.cursor,
        cells: [...g.deal.cells],
        items: g.deal.items.map((item) => ({ item, name: itemName(item) })),
        revealed: [...g.revealed],
        pair: g.pair,
        erased: g.erased,
        win: g.win,
        confirm: g.confirm ? { ...g.confirm } : null,
        text: {
          message,
          skip: t.message(T(g.card === 2 ? 'Cancel' : 'NextCard')),
          stop: t.message(T('StopScratching')),
          yes: t.t('bagYes'),
          no: t.t('bagNo'),
        },
      };
    },
    input: () => undefined,
    tick(f: InputFrame): Step {
      const m = f.tap ? /^scratch:(-?\d+),(-?\d+)$/.exec(f.tap) : null;
      if (m) stylus = { x: Number(m[1]), y: Number(m[2]) };
      else if (f.tap === 'scratch-up') stylus = null;
      game.step({ pressed: f.pressed, held: f.held, stylus, ...(f.tap && !m && f.tap !== 'scratch-up' ? { tap: f.tap } : {}) });
      for (const e of game.events) {
        if ('se' in e) menuSe(ctx, se(e.se));
        else stopSe(se(e.stop));
      }
      if (!game.done) return undefined;
      return { close: { app: 'scratch-off', won: game.won.map((w) => ({ ...w })) } };
    },
  };
}
