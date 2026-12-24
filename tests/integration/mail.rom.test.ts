/**
 * Mail on the ROM (OPENSINNOH_NDS_ROM): the imported stationery, an older save's plain stationery, and `sys-mail`: written
 * on Grass Mail from the bag, read and taken in the party, given back from the PC's MAILBOX by the ROM's own scripts.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { EASY_CHAT_SENTENCE_BANKS, setupPokemon } from '@opensinnoh/contracts';
import { CountingStubLog, createGame, gameDriver, SAVE_SCHEMA_VERSION } from '@opensinnoh/game';
import { runReplay } from '../replay.ts';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { romPacks, romSlice } from '../rom.ts';
import { poffinReplay } from './poffin-replays.ts';

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('Mail (OPENSINNOH_NDS_ROM)', () => {
  const newGame = () => createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z' });

  it('imports the twelve stationeries with their art, and the sentences', () => {
    const { registries } = newGame();
    const mail = [...registries.newGame.values()][0]!.mail!;
    expect(mail.map((m) => registries.items.get(m.item)!.pocket)).toEqual(Array(12).fill('mail'));
    expect(new Set(mail.map((m) => m.item)).size).toBe(12);
    expect([...registries.items.values()].filter((i) => i.pocket === 'mail')).toHaveLength(12);
    expect(mail.flatMap((m) => [...m.ink, ...m.writeInk]).every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
    const sheet = (name: string) => registries.ui2d.get(`platinum:ui2d/mail/${name}` as Id)!;
    for (let i = 0; i < 12; i++) for (const kind of ['paper', 'write']) expect(sheet(`${kind}_${String(i).padStart(2, '0')}`).cells[0]).toMatchObject({ w: 256, h: 192 });
    // Three lines, CONFIRM, CANCEL.
    expect(sheet('fields').cells.map((c) => [-c.ox, -c.oy, c.w, c.h])).toEqual([[24, 24, 208, 32], [24, 64, 208, 32], [24, 104, 208, 32], [168, 156, 64, 24], [24, 156, 64, 24]]);
    expect(EASY_CHAT_SENTENCE_BANKS.map((b) => registries.textBanks.get(`platinum:${b}` as Id)!.messages.length)).toEqual([20, 20, 20, 20, 20]);
  });

  it("an older save loads: stationery held there stays a plain item, and the PC's mailbox is empty", async () => {
    const game = newGame();
    const start = await runReplay(gameDriver(game), 'warp platinum:MAP_HEADER_OREBURGH_CITY_POKECENTER_1F 12 4 up\nuntil idle\n', { registries: game.registries, seed: 1, name: 'start', repeat: false });
    expect(start.error).toBeUndefined();
    for (let i = 0; i < 300 && !game.world.idle(); i++) game.step({ held: [], pressed: [], touch: null });
    const letter = 'platinum:ITEM_GRASS_MAIL' as Id;
    game.state.party.push({ ...setupPokemon(game.state, game.registries, 0, 'platinum:SPECIES_PIPLUP' as Id, 5), heldItem: letter });
    const old = JSON.parse(JSON.stringify(game.save())) as { state: Record<string, unknown> };
    old.state.schemaVersion = 24;
    delete old.state.mailbox;
    delete old.state.poisonSteps;
    delete old.state.mapHistory;
    game.load(old);
    expect(game.state).toMatchObject({ schemaVersion: SAVE_SCHEMA_VERSION, mailbox: [], party: [{ heldItem: letter }] });
    expect(game.state.party[0]!.mail).toBeUndefined();
  });

  poffinReplay('sys-mail');
});
