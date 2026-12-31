/**
 * Mods' own species, moves, abilities, items and types in battles in the app, on the real ROM (OPENSINNOH_NDS_ROM;
 * skipped without it): one mod with all of them on a trainer of its own, one that changes the game's type chart and a
 * move's category, and both on together. What such battles do in detail is packages/battle/src/sim/mods.rom.test.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Id, PackData } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { runReplay } from './replay.ts';
import { seedRomImport } from './seed.ts';
import { plainText } from '../../packages/app/src/ui/strings.ts';
import { appStrings } from './words.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const P = (s: string) => `platinum:${s}` as Id;
const G = (s: string) => `glint:${s}` as Id;

const mod = (id: string, data: Partial<PackData>): PackData => ({
  manifest: { id, name: id, version: '1.0.0', engine: '^1.0.0', base: 'platinum', dependencies: { platinum: '*' }, loadAfter: ['platinum'] },
  registries: {}, scripts: { labels: {} }, patches: [], remove: [], provenance: 'original', ...data,
});

/** Its records take what they do not test (a picture, texts) from the player's own game, as the test runs. */
function mods(): PackData[] {
  const { registries: reg } = loadGamePacks([romSlice().pack]);
  const without = (record: object) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'sourceIndex'));
  const description = P('text/646/1');
  const trainer = [...reg.trainers.values()].find((t) => t.party.length && !t.items.length && !t.rematches)!;
  const glint = mod('glint', {
    registries: {
      types: [{ id: G('TYPE_GLINT'), name: 'GLINT', matchups: [{ type: P('TYPE_NORMAL'), multiplier: 20, foresight: false }] }],
      moves: [{ id: G('MOVE_GLINT'), name: 'Glint Burn', type: G('TYPE_GLINT'), category: 'special', power: 20, accuracy: 100, pp: 10, priority: 0, effect: P('BATTLE_EFFECT_BURN_HIT'), effectChance: 100, target: 'SINGLE_TARGET', flags: ['CAN_PROTECT'], contest: { effect: 0, type: 0 }, description }],
      abilities: [{ id: G('ABILITY_FLOAT'), name: 'Glint Float', description, like: P('ABILITY_LEVITATE') }],
      items: [{ ...without(reg.items.get(P('ITEM_LEFTOVERS'))!), id: G('ITEM_SHARD'), name: 'Glint Shard' }],
      species: [{ ...without(reg.species.get(P('SPECIES_BUNEARY'))!), id: G('SPECIES_GLINT'), name: 'GLINTMON', eggSpecies: G('SPECIES_GLINT'), evolutions: [], types: [G('TYPE_GLINT'), G('TYPE_GLINT')], abilities: [G('ABILITY_FLOAT'), null], learnset: [{ level: 1, move: G('MOVE_GLINT') }] }],
      pokemonSprites: [{ ...without(reg.pokemonSprites.get(P('SPECIES_BUNEARY'))!), id: G('SPECIES_GLINT') }],
      trainers: [{ ...without(trainer), id: G('TRAINER_GLINT'), party: [{ ...trainer.party[0]!, species: G('SPECIES_GLINT'), level: 30, moves: [G('MOVE_GLINT')], item: G('ITEM_SHARD') }] }],
    } as never,
  });
  const changes = mod('changes', {
    patches: [
      { registry: 'types', id: P('TYPE_NORMAL'), operations: [{ op: 'replace', path: '/matchups', value: [{ type: P('TYPE_ROCK'), multiplier: 20, foresight: false }] }] },
      { registry: 'moves', id: P('MOVE_TACKLE'), operations: [{ op: 'replace', path: '/category', value: 'special' }] },
    ],
  });
  return [glint, changes];
}

async function open(page: Page, packs: PackData[], on: string[]): Promise<void> {
  await page.evaluate(async ([json, on]) => {
    const source = (await new Function('return import("/__test/pack-source.js")')()) as typeof import('../../packages/app/src/pack-source.ts');
    const installed = await source.installedMods(async () => [], []);
    for (const pack of JSON.parse(json) as PackData[]) await installed.installs.put({ pack, assets: new Map() });
    localStorage.setItem('lantern-nds:mods', on);
  }, [JSON.stringify(packs), JSON.stringify(on)] as [string, string]);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  expect(await page.evaluate(() => window.openSinnohGame!.snapshot().state.packs.map((p) => p.id))).toEqual(['platinum', ...on]);
}

/** The first Pokémon uses its first move for a turn: everything said. */
async function fight(page: Page, packs: PackData[], [species, move]: [string, string], setup: object): Promise<string> {
  const { registries } = loadGamePacks([romSlice().pack, ...packs]);
  const r = await runReplay(pageDriver(page, 'test-artifacts/mods-battle', 'setup'), `
party 0 ${species} 30 ${move}
set var platinum:VAR_PLAYER_HOUSE_SPECIAL_PROGRAM_STATE 1
warp platinum:MAP_HEADER_TWINLEAF_TOWN_PLAYER_HOUSE_2F 4 6 down
until idle
`, { registries, repeat: false, seed: 1 });
  expect(r.error).toBeUndefined();
  await page.evaluate(() => window.openSinnohApp!.game.loadBattleEngine());
  return page.evaluate((setup) => {
    const g = window.openSinnohGame!;
    window.openSinnohApp!.game.world.startBattle(setup as never);
    const said: string[] = [];
    const next = () => {
      for (let t = 0; t < 8000; t++) {
        g.advance(1);
        const view = g.battleView();
        if (view?.message?.done && said.at(-1) !== view.message.text) said.push(view.message.text);
        if (view?.prompt?.kind === 'command') return;
      }
      throw new Error(`no command prompt after: ${said.join(' ')}`);
    };
    next();
    g.battleChoose({ kind: 'move', slot: 0 });
    next();
    return said.join(' ').replace(/\s+/g, ' ');
  }, setup);
}

/** A battle text of the game with its slots filled, as `fight` returns what was said. */
const says = (id: string, slots: string[] = []) => plainText(loadGamePacks([romSlice().pack]).registries.texts.get(id as Id)!.text, slots).replace(/\s+/g, ' ');

test('battles with a mod on: its own records on either side, a changed type chart and move, and both mods', async ({ page }, info) => {
  test.setTimeout(400_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  const [glint, changes] = mods() as [PackData, PackData];
  const its: [string, string] = ['glint:SPECIES_GLINT', 'glint:MOVE_GLINT'];
  const snorlax: [string, string] = ['platinum:SPECIES_SNORLAX', 'platinum:MOVE_TACKLE'];
  const trainer = { kind: 'trainer', trainers: ['glint:TRAINER_GLINT'], wild: [] };
  // A mod's move has another move's line (messages.ts `moveUsed`), Pound's, with its own name.
  const { registries } = loadGamePacks([romSlice().pack]);
  const pound = registries.moves.get('platinum:MOVE_POUND' as Id)!.name;
  const foeUsed = says('platinum:text/0/5', ['GLINTMON']).replace(pound, 'Glint Burn');
  const effective = says('platinum:BattleStrings_Text_ItsSuperEffective');
  const geodude = { kind: 'wild', trainers: [], wild: [{ species: 'platinum:SPECIES_GEODUDE', level: 30 }] };

  await open(page, [glint, changes], ['glint']);
  expect(await fight(page, [glint], its, trainer)).toContain(foeUsed);
  // Its move in the list: the type has no icon of the ROM's, so its name.
  await page.waitForFunction(() => window.openSinnohApp?.sceneLoading() === false, undefined, { timeout: 120_000 });
  await page.locator('.bc-fight').click();
  await expect(page.locator('.bc-move').first()).toHaveAttribute('aria-label', appStrings().aria.battleMove('Glint Burn', 'GLINT', 9, 10));
  await page.screenshot({ path: info.outputPath('glint-moves.png') });
  const burned = await fight(page, [glint], snorlax, trainer);
  const name = registries.species.get(snorlax[0] as Id)!.name;
  expect(burned.slice(burned.indexOf(effective))).toContain(says('platinum:BattleStrings_Text_PokemonWasBurned_Ally', [name]));
  expect(burned).toContain(effective);

  await open(page, [glint, changes], ['changes']);
  expect(await fight(page, [changes], snorlax, geodude)).toContain(effective);

  await open(page, [glint, changes], ['glint', 'changes']);
  expect(await fight(page, [glint, changes], its, trainer)).toContain(foeUsed);
  expect(await fight(page, [glint, changes], snorlax, geodude)).toContain(effective);
  expect(errors).toEqual([]);
});
