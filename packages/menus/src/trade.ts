/**
 * The trade scene (decomp cutscenes/trade_sequence, TRADE_TYPE_NORMAL), without input: `TradeScene` (trade-scene.ts) runs
 * its seven phases, and this gives it the two Pokémon with their pictures' animations and cries, the texts and the sounds.
 * The trade BGM plays throughout.
 */
import { isShiny, monGender, type Id } from '@opensinnoh/core';
import { dexOf, type AppRequest, type TradeView } from '@opensinnoh/contracts';
import type { MenuContext } from './context.ts';
import { FrontAnim } from './front-anim.ts';
import { monName } from './party.ts';
import type { Screen, Step } from './stack.ts';
import { TradeScene } from './trade-scene.ts';

/** The trade bank (decomp TEXT_BANK_TRADE): will be sent, bye-bye, sent over, take good care. */
export const TRADE_MESSAGES = [0, 1, 2, 3].map((n) => `pl_msg_00000350_${String(n).padStart(5, '0')}`);

type Trade = Extract<AppRequest, { app: 'trade' }>;

export function tradeScreen(ctx: MenuContext, request: Trade, done: () => Step): Screen {
  const t = ctx.text;
  const dex = dexOf(ctx.registries);
  const sound = ctx.host.sound;
  const slots = [monName(ctx, request.sent), monName(ctx, request.received), request.otName];
  /** Both Pokémon change between their two pictures with their cry (PokemonSprite_InitAnim: no script moves them here). */
  const anims: Partial<Record<'sent' | 'received', FrontAnim>> = {};
  const look = (which: 'sent' | 'received') => {
    const m = request[which];
    const entrance = anims[which]?.view;
    return { species: m.species, form: m.form, shiny: isShiny(m.otId, m.pid), female: monGender(dex, m) === 'female', ball: m.ball, ...(entrance ? { entrance } : {}) };
  };
  const seq = (name: string): Id | null => {
    const id = t.id(name);
    if (ctx.registries.sequences.has(id)) return id;
    ctx.log.stub('menus:trade-sound', `the pack has no ${name}: the trade plays without it`);
    return null;
  };
  let message: string | null = null;
  let begun = false;
  const scene = new TradeScene({
    se(name) {
      const id = seq(name);
      if (id) sound?.playSe(id);
    },
    message(n) {
      message = n === null ? null : t.message(TRADE_MESSAGES[n]!, ...slots);
    },
    cry(which) {
      anims[which] = new FrontAnim(ctx, request[which], { framesOnly: true });
    },
    fanfare() {
      const id = seq('SEQ_FANFA5');
      if (id) sound?.playFanfare(id);
    },
    fanfarePlaying: () => !!sound?.waitFanfare(),
  });

  return {
    view(): TradeView {
      return {
        app: 'trade',
        background: request.background,
        ...scene.view(),
        sent: look('sent'),
        received: { ...look('received'), mirrored: !dex.form(request.received.species, request.received.form).flipSprite },
        message: message === null ? null : { text: message, waiting: false },
      };
    },
    tick(): Step {
      if (!begun) {
        begun = true;
        const bgm = seq('SEQ_KOUKAN');
        if (bgm) sound?.playCutsceneBgm(bgm);
      }
      const over = scene.tick();
      anims.sent?.tick();
      anims.received?.tick();
      if (over) return done();
    },
    input(): Step {
      return;
    },
  };
}
