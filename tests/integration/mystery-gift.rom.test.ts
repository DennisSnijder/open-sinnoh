/**
 * Mystery Gift on the ROM (docs/decisions.md "Mystery Gift with gift codes"): the questionnaire's unlock, gifts by
 * (test-only) gift code with the refusals, the Wonder Cards, and the Poké Mart deliveryman's item and Pokémon gifts.
 * Each `sys-` replay runs on the run's seeds (tests/soak.ts) with the driver's save round trip.
 */
import { describe, expect, it } from 'vitest';
import { createGame, CountingStubLog, gameDriver } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { createWorld } from '@opensinnoh/world';
import { createScriptRunner } from '@opensinnoh/vm';
import { createBattle } from '@opensinnoh/battle';
import { createApp, RECEIVE_TICKS, SEARCH_TICKS } from '@opensinnoh/menus';
import { allowTestGiftCodes, TEST_GIFT_CODES } from '@opensinnoh/services';
import { DEFAULT_DEVICE_OPTIONS, type AppHost, type GameState, type MysteryGiftView, type Registries } from '@opensinnoh/contracts';
import { DEFAULT_CLOCK, type Button, type Id } from '@opensinnoh/core';
import { audioTrace, fixtureAudio } from '../fixtures/audio.ts';
import { romPacks, romSlice } from '../rom.ts';
import { readReplay, resolveReplay } from '../rom-replays/sys-replays.ts';
import { SEEDS } from '../soak.ts';

/**
 * The phrase's four words (the replay's last ones) as the ROM's language has them: in its order (French says "TOUS HEUREUX /
 * CONNEXION Wi-Fi"), and where it has another word of the same list (Korean's second one), that one.
 */
function inPhraseOrder(replay: string, registries: Registries): string {
  const text = (id: string) => registries.texts.get(id as Id)!.text;
  const [before, after] = replay.split('# The phrase:');
  const phrase = text('platinum:MysteryGiftPhrase_EveryoneHappyWiFiConnection');
  const words = phrase.split(/\s/);
  const inPhrase = (id: string) => {
    if (phrase.includes(text(id))) return id;
    const list = id.slice(0, id.lastIndexOf('_') + 1);
    return [...registries.texts.values()].find((t) => t.id.startsWith(list) && words.includes(t.text))!.id;
  };
  const picks = [...after!.matchAll(/(\+1 tap group:\d+\n\+1 tap word:)(\S+)/g)].map((m) => ((id) => ({ lines: m[1]! + id, word: text(id) }))(inPhrase(m[2]!)));
  const ordered = [...picks].sort((a, b) => phrase.indexOf(a.word) - phrase.indexOf(b.word));
  let i = 0;
  return `${before}# The phrase:${after!.replace(/\+1 tap group:\d+\n\+1 tap word:\S+/g, () => ordered[i++]!.lines)}`;
}

const REPLAYS = ['sys-mystery-gift-unlock', 'sys-mystery-gift-receive', 'sys-mystery-gift-regigigas'];

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Mystery Gift (OPENSINNOH_NDS_ROM)', () => {
  it('imports the vars and texts the gifts use', () => {
    const { pack } = romSlice();
    const vars = pack.registries.vars as { id: string; sourceIndex?: number }[];
    // The Shaymin gift's VAR_SHAYMIN_EVENT_STATE (contracts SHAYMIN_EVENT_STATE_VAR).
    expect(vars.find((v) => v.id === 'platinum:VAR_SHAYMIN_EVENT_STATE')?.sourceIndex).toBe(0x4057);
  });

  for (const file of REPLAYS)
    for (const seed of SEEDS)
      it(`${file} on seed ${seed}, save round trip`, async () => {
        const { pack } = romSlice();
        const log = new CountingStubLog(() => {});
        const game = createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createBattle, createApp, seed, log, now: () => '2009-03-22T12:00:00Z' });
        const result = await runReplay(gameDriver(game), file === 'sys-mystery-gift-unlock' ? inPhraseOrder(readReplay(`${file}.replay`), game.registries) : readReplay(`${file}.replay`), { name: `${file}.replay`, resolve: resolveReplay, registries: game.registries, seed });
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expect(log.report().map((s) => s.key).sort()).toEqual([]);
      }, 180000);

  /** The Mystery Gift app over a new game's state, with the sound system's starts traced by sequence number. */
  function mysteryGift(edit: (state: GameState) => void = () => {}) {
    const { pack } = romSlice();
    const game = createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2009-03-22T12:00:00Z' });
    const { state, registries } = game;
    edit(state);
    const audio = fixtureAudio(registries, state);
    const sounds = audioTrace(audio, registries, () => state.tick);
    const host: AppHost = { sound: audio, options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
    const app = createApp({ app: 'mystery-gift' }, { registries, state, host, log: { stub: () => {} } });
    const step = (button?: Button, tap?: string) => {
      app.step({ held: button ? [button] : [], pressed: button ? [button] : [], touch: null, ...(tap ? { tap } : {}) });
      audio.tick();
      state.tick++;
    };
    const heard = (from = 0) => sounds.filter((s) => s.op === 'start').map((s) => [s.tick - from, s.source]);
    /** Until its message has printed. */
    const read = () => {
      do step();
      while ((app.view() as MysteryGiftView).message?.page !== undefined);
    };
    return { state, step, read, sounds, heard, view: () => app.view() as MysteryGiftView };
  }

  it('sounds: list moves, choices and cancel confirm; "no gift" confirms as it shows', () => {
    const g = mysteryGift();
    g.step('down'); // RECEIVE GIFT → EXIT
    g.step('up');
    g.step('a'); // RECEIVE GIFT: the code keyboard
    expect(g.heard()).toEqual([[0, 1500], [1, 1500], [2, 1500]]);
    g.step(undefined, 'type:QQQQQQQQ'); // SEQ_SE_DP_BOX02
    g.step(undefined, 'ok'); // SEQ_SE_DP_PIRORIRO
    expect(g.heard().slice(3).map(([, s]) => s)).toEqual([1515, 1506]);
    g.sounds.length = 0;
    const at = g.state.tick;
    for (let i = 0; i < SEARCH_TICKS + 2; i++) g.step();
    expect(g.heard(at)).toEqual([[SEARCH_TICKS - 1, 1500]]);
    g.read();
    g.sounds.length = 0;
    g.step('a'); // the message goes
    g.step('b'); // EXIT by cancel
    expect(g.heard().map(([, s]) => s)).toEqual([1500, 1500]);
  });

  it('a received gift shows its card; CHECK CARD opens a card, its list, and its back by turning it over', () => {
    allowTestGiftCodes(true);
    try {
      const g = mysteryGift();
      g.step('a');
      g.step(undefined, `type:${TEST_GIFT_CODES.darkrai}`);
      g.step(undefined, 'ok');
      expect(g.view().message).toMatchObject({ dial: true });
      for (let i = 0; i < SEARCH_TICKS + 2; i++) g.step();
      g.read();
      expect(g.view()).toMatchObject({ offer: expect.any(String), card: null });
      g.step('a');
      expect(g.view().message).toMatchObject({ dial: true });
      for (let i = 0; i < RECEIVE_TICKS + 2; i++) g.step();
      g.read();
      g.step('a');
      g.read();
      g.step('a');
      expect(g.view()).toMatchObject({ menu: null, message: null, card: { face: 'front', height: 1, alone: false } });
    } finally {
      allowTestGiftCodes(false);
    }
    // Another visit, with the card saved.
    const g = mysteryGift((s) => (s.mysteryGift = { unlocked: true, received: ['darkrai', 'shaymin'], cards: [{ gift: 'darkrai', received: '2009-03-22' }, null, { gift: 'shaymin', received: '2009-03-23' }], deliveries: [null, null, null, null, null, null, null, null] }));
    g.step('down');
    g.step('a');
    expect(g.view()).toMatchObject({ menu: null, message: null, card: { face: 'front', index: 0, count: 2, alone: true } });
    g.step('down');
    expect(g.view().card!.index).toBe(1);
    g.step('a');
    expect(g.view().menu!.entries).toHaveLength(3);
    expect(g.view().card!.alone).toBe(false);
    g.step('a'); // INFO
    expect(g.view().menu).toBeNull();
    const turned = Array.from({ length: 8 }, () => (g.step(), g.view().card!));
    expect(turned.map((c) => c.face)).toEqual(['front', 'front', 'front', 'front', 'back', 'back', 'back', 'back']);
    expect(turned.at(-1)!.height).toBe(1);
    g.step('b'); // turns it back, its list open again
    for (let i = 0; i < 8; i++) g.step();
    expect(g.view()).toMatchObject({ menu: { cursor: 0 }, card: { face: 'front', height: 1, index: 1 } });
    g.step('b');
    expect(g.view().card!.alone).toBe(true);
    g.step('b');
    expect(g.view()).toMatchObject({ card: null, menu: { cursor: 0 } });
  });

  it('sounds: a received gift plays SEQ_SE_DP_UG_020 as "received" shows', () => {
    allowTestGiftCodes(true);
    try {
      const g = mysteryGift();
      g.step('a');
      g.step(undefined, `type:${TEST_GIFT_CODES.darkrai}`);
      g.step(undefined, 'ok');
      for (let i = 0; i < SEARCH_TICKS + 2; i++) g.step();
      g.read();
      g.sounds.length = 0;
      const at = g.state.tick;
      g.step('a'); // YES
      for (let i = 0; i < RECEIVE_TICKS + 2; i++) g.step();
      expect(g.heard(at)).toEqual([[0, 1500], [RECEIVE_TICKS, 1572]]);
    } finally {
      allowTestGiftCodes(false);
    }
  });
});
