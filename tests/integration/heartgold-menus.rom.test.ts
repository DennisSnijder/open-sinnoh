/**
 * HeartGold H4 on the real ROM (OPENSINNOH_HGSS_ROM; docs/research/heartgold-1.md): the menus' and services' records
 * (the engine's own sounds by role, cries, door sounds, window frames, the Johto Pokédex, the marts, the start menu's
 * unlocks and the sixteen badges, the menus' texts) and every menu opening headless on them.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBattle } from '@opensinnoh/battle';
import { DEFAULT_CLOCK, type Id } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, engineSequence, giveItem, markCaught, newGameRecord, setupPokemon, type AppHost, type AppRequest, type AppView, type BagView, type MartView, type StartMenuView } from '@opensinnoh/contracts';
import { CountingStubLog, createGame, gameDriver, loadGamePacks } from '@opensinnoh/game';
import { DETERMINISM, runReplay } from '../replay.ts';
import { createApp, menuTextNames } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { HEARTGOLD_ROM, hgssSlice } from '../hgss-rom.ts';
import { SEEDS } from '../soak.ts';

const hg = (s: string) => `heartgold:${s}` as Id;
const services = readFileSync(join(import.meta.dirname, '../hgss-replays/hg-h4-services.replay'), 'utf8');
const daycare = readFileSync(join(import.meta.dirname, '../hgss-replays/hg-h4-daycare.replay'), 'utf8');
/**
 * The logs on the services' path: the follower command before the nurse's (ScrCmd_599, the follower lane's), the
 * healing machine timed without its art (no NewGame.healMachine yet), and HeartGold's game records (not read).
 */
/** fldeff: HeartGold's import alone has no records for Platinum's step effects (the ripple, the exit mats' arrow). */
const SERVICE_STUBS = ['cmd:hg_cmd_599', 'fldeff:0x15', 'fldeff:0xe', 'game-records:none', 'heal-machine'];

describe.skipIf(!HEARTGOLD_ROM)('HeartGold H4: menus and services (OPENSINNOH_HGSS_ROM)', () => {
  it("plays the engine's own sounds as HeartGold's, by its numbers in its own data, with its cries", () => {
    const { registries } = loadGamePacks([hgssSlice().pack]);
    // Menus, field and battle by Platinum's numbers: HeartGold's sequence for the same use.
    expect(engineSequence(registries, 1500)).toBe(hg('SEQ_SE_DP_SELECT'));
    expect(engineSequence(registries, 1504)).toBe(hg('SEQ_SE_DP_SELECT78'));
    expect(engineSequence(registries, 1796)).toBe(hg('SEQ_SE_DP_HINSI'));
    expect(engineSequence(registries, 1141)).toBe(hg('SEQ_GS_SHINKA'));
    expect(engineSequence(registries, 1500, 'start-cancel')).toBe(hg('SEQ_SE_GS_GEARCANCEL'));
    expect(engineSequence(registries, 'SEQ_ASA')).toBe(hg('SEQ_ME_ASA'));
    expect(engineSequence(registries, 'SEQ_SE_DP_DOOR')).toBe(hg('SEQ_SE_DP_DOOR'));
    // Scripts and move animations name HeartGold's own numbers.
    expect(registries.sequences.get(hg('SEQ_SE_DP_SELECT'))!.sourceIndex).toBe(1500);
    expect(registries.sequences.get(hg('SEQ_GS_SHINKA'))!.sourceIndex).toBe(1011);
    // A cry per species (Ho-Oh's on the title, Marill's in Oak's intro).
    expect(registries.cries.size).toBe(493);
    expect(registries.cries.has(hg('SPECIES_HO_OH'))).toBe(true);
    // Doors open with their type's sounds (GetDoorSE), as HeartGold's numbers.
    const doors = [...registries.props.values()].filter((p) => p.doorSounds);
    expect(doors.length).toBeGreaterThan(0);
    for (const d of doors) expect([...registries.sequences.values()].some((s) => s.sourceIndex === d.doorSounds!.open)).toBe(true);
  });

  it('imports the window frames, the Johto Pokédex, the marts, the start menu unlocks and sixteen badges', () => {
    const { registries } = loadGamePacks([hgssSlice().pack]);
    for (let f = 0; f < 20; f++) expect(registries.ui2d.has(hg(`ui2d/windows/message_box_${String(f).padStart(2, '0')}`))).toBe(true);
    expect(registries.ui2d.has(hg('ui2d/windows/standard_field'))).toBe(true);
    // Every species with a Johto number has its entry; the Johto order starts with the three starters.
    const johto = [...registries.species.values()].filter((s) => s.regionalDex !== undefined).sort((a, b) => a.regionalDex! - b.regionalDex!);
    expect(johto.slice(0, 4).map((s) => s.id)).toEqual([hg('SPECIES_CHIKORITA'), hg('SPECIES_BAYLEEF'), hg('SPECIES_MEGANIUM'), hg('SPECIES_CYNDAQUIL')]);
    for (const s of johto) expect(s.dex, s.id).toBeDefined();
    const record = newGameRecord(registries);
    expect(record.pokedexUnknown).toBeDefined();
    // The common mart's stock grows with badges (ScrCmd_MartBuy's tiers); the special marts by number.
    const common = registries.marts.get(hg('MART_COMMON'))!;
    expect(common.items.filter((i) => i.minBadges === 0).map((i) => i.item)).toEqual([hg('ITEM_POKE_BALL'), hg('ITEM_POTION'), hg('ITEM_ANTIDOTE'), hg('ITEM_PARLYZ_HEAL')]);
    expect(common.items.find((i) => i.item === hg('ITEM_FULL_RESTORE'))!.minBadges).toBe(8);
    expect([...registries.marts.values()].filter((m) => m.sourceIndex !== undefined)).toHaveLength(30);
    expect(record.startMenu).toEqual({ bag: hg('FLAG_GOT_BAG'), trainerCard: hg('FLAG_GOT_TRAINER_CARD'), save: hg('FLAG_GOT_SAVE_BUTTON'), options: hg('FLAG_GOT_OPTIONS_BUTTON'), pokegear: { flag: hg('FLAG_GOT_POKEGEAR'), label: hg('msg_0196_00014') } });
    expect(record.badges).toHaveLength(16);
  });

  it('gives every menu its text: only names of systems HeartGold lacks, and the Platinum story objectives, stay empty', () => {
    const { pack, report } = hgssSlice();
    const { registries } = loadGamePacks([pack]);
    const empty = report.unknowns['ui-text-empty'] ?? [];
    // Platinum's box wallpapers, seals, Pokétch apps, its Mystery Gift date and signature prompts, its objectives.
    for (const name of empty) expect(name).toMatch(/^(pl_msg_00000018_|pl_msg_0000054[23]_|BattleCastleSelfApp_|Drawing_|MysteryGiftMenu_|NamingScreen_Text_ThanksPrompt|OpenSinnoh_Objective_)/);
    for (const name of ['Bag_Text_SellHowMany', 'BoxText_ConfirmExit', 'PokemonSummary_Text_PageTitleInfo', 'pl_msg_00000543_00005', 'pl_msg_00000395_00007', 'OptionsMenu_Text_TextSpeedDescription']) expect(registries.texts.get(hg(name))!.text, name).not.toBe('');
    // The price question takes the count and the total (HeartGold names no item there).
    expect(registries.texts.get(hg('pl_msg_00000543_00005'))!.text).toBe('For {var 1}, that will\nbe ${var 2}, please.');
    expect(menuTextNames().every((n) => registries.texts.has(hg(n)))).toBe(true);
    // Named as the pack loads, not by the import (packages/game own-records.ts).
    expect(registries.texts.get(hg('BattleBag_Text_CantUseBallPokemonHidden'))!.text).toBe(registries.texts.get(hg('msg_0005_00047'))!.text);
  });

  it('opens every start menu entry, the PC, a mart, the naming keyboard and the Day Care pick, and closes them', () => {
    const { pack } = hgssSlice();
    const stubs: string[] = [];
    const log = new CountingStubLog((l) => stubs.push(l));
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createApp, seed: 1, log, now: () => '2026-01-01T00:00:00.000Z' });
    game.advance(30);
    const { state: s, registries: reg } = game;
    s.party = [setupPokemon(s, reg, 0, hg('SPECIES_CYNDAQUIL'), 12), setupPokemon(s, reg, 1, hg('SPECIES_PIDGEY'), 5)];
    for (const m of s.party) markCaught(s, reg, m);
    s.pokedex.obtained = true;
    for (const f of ['FLAG_GOT_BAG', 'FLAG_GOT_TRAINER_CARD', 'FLAG_GOT_SAVE_BUTTON', 'FLAG_GOT_OPTIONS_BUTTON', 'FLAG_GOT_POKEGEAR']) s.flags[hg(f)] = true;
    for (const item of ['ITEM_POTION', 'ITEM_POKE_BALL', 'ITEM_TM01', 'ITEM_REPEL']) giveItem(s, reg, hg(item), 3);
    const press = (b: 'start' | 'b', n = 6) => {
      game.press(b);
      game.advance(2);
      game.release(b);
      game.advance(n);
    };
    press('start', 10);
    const menu = game.app() as StartMenuView;
    expect(menu.entries.map((e) => e.id)).toEqual(['pokedex', 'pokemon', 'bag', 'pokegear', 'trainer', 'save', 'options', 'exit']);
    const opened: string[] = [];
    menu.entries.forEach((e, i) => {
      if (e.id === 'save' || e.id === 'exit') return;
      game.tap(`entry:${i}`);
      game.advance(30);
      opened.push(game.app()!.app);
      if (e.id === 'bag') expect((game.app() as BagView).pockets).toEqual(['ITEMS', 'MEDICINE', 'POKé BALLS', 'TMs & HMs', 'BERRIES', 'Mail', 'BATTLE ITEMS', 'KEY ITEMS']);
      for (let k = 0; k < 3 && game.app()?.app !== 'start-menu'; k++) press('b', 30);
      expect(game.app()?.app).toBe('start-menu');
    });
    expect(opened).toEqual(['pokedex', 'party', 'bag', 'pokegear', 'trainer-card', 'options']);

    const host: AppHost = { sound: game.sound, options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
    const open = (request: AppRequest): AppView => {
      const app = createApp(request, { registries: reg, state: s, host, log });
      app.step({ held: [], pressed: [], touch: null });
      app.step({ held: ['a'], pressed: ['a'], touch: null });
      app.step({ held: [], pressed: [], touch: null });
      return app.view()!;
    };
    expect(open({ app: 'storage', mode: 'deposit' }).app).toBe('storage');
    const mart = open({ app: 'mart', mart: hg('MART_COMMON'), countVar: null, greeting: null }) as MartView;
    expect(mart.rows.slice(0, 2).map((r) => r.item)).toEqual([hg('ITEM_POKE_BALL'), hg('ITEM_POTION')]);
    expect(open({ app: 'naming', kind: 'player' } as AppRequest).app).toBe('naming');
    expect(open({ app: 'daycare-select' }).app).toBe('party');
    // Only the Pokégear placeholder is logged: every sound the menus played is HeartGold's.
    expect([...new Set(stubs.map((l) => l.slice(0, l.indexOf(':', l.indexOf(':') + 1))))]).toEqual(['[stub] menus:pokegear']);
  });

  it.each(SEEDS)('hg-h4-services.replay: uses a Potion, heals, deposits into the PC and buys, from seed %i with a save round trip', async (seed) => {
    const { pack } = hgssSlice();
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createBattle, createApp, seed, log, now: () => '2026-01-01T00:00:00.000Z' });
    const result = await runReplay(gameDriver(game), services, { registries: game.registries, seed, name: 'hg-h4-services.replay' });
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.determinism).toBe(DETERMINISM);
    expect(result.roundTrip).toBe('identical');
    // Healed to full, the Pidgey in BOX 1, the Potion bought.
    expect(game.state.party.map((m) => m.hp === m.stats.hp)).toEqual([true]);
    expect(game.state.boxes[0]!.slots[0]?.species).toBe(hg('SPECIES_PIDGEY'));
    expect(log.report().map((s) => s.key).sort()).toEqual(SERVICE_STUBS);
  }, 300_000);

  it('hg-h4-daycare.replay: the Day Care takes a Pokémon (seed 1, with a save round trip)', async () => {
    const { pack } = hgssSlice();
    const log = new CountingStubLog(() => {});
    const game = createGame({ packs: [pack], createWorld, createScriptRunner, createBattle, createApp, seed: 1, log, now: () => '2026-01-01T00:00:00.000Z' });
    const result = await runReplay(gameDriver(game), daycare, { registries: game.registries, seed: 1, name: 'hg-h4-daycare.replay' });
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.determinism).toBe(DETERMINISM);
    expect(result.roundTrip).toBe('identical');
    expect(log.report()).toEqual([]);
  }, 300_000);
});
