/**
 * Random keys, taps, swipes and clicks in the real page on the real ROM (OPENSINNOH_NDS_ROM; skipped without it):
 * monkey.ts says what is pressed and what is looked for. The soak (OPENSINNOH_SOAK=1) plays more seeds, for longer.
 * OPENSINNOH_MONKEY_RUNS, _FROM (the first seed) and _PRESSES (a run) set how many, for every start.
 * A run that fails leaves its presses in `presses.json`; OPENSINNOH_MONKEY_REPLAY=<that file> makes them again, for the
 * same test (`-g "field, seed 3"`, its project and _FROM).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { Prng, type Id } from '@opensinnoh/core';
import { giveItem, POKETCH_APPS, poketchAppId, registerPoketchApp, setupPokemon, type SaveEnvelope } from '@opensinnoh/contracts';
import { applySetupLine, CountingStubLog, createGame } from '@opensinnoh/game';
import { loadEngine } from '../../packages/cli/src/engine.ts';
import { romPacks, romSlice } from '../rom.ts';
import { SOAK } from '../soak.ts';
import { Monkey, prepare, type Press } from './monkey.ts';
import { seedRomImport } from './seed.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const RUNS = Number(process.env.OPENSINNOH_MONKEY_RUNS ?? (SOAK ? 2 : 1));
const FROM = Number(process.env.OPENSINNOH_MONKEY_FROM ?? 1);
const PRESSES = Number(process.env.OPENSINNOH_MONKEY_PRESSES ?? (SOAK ? 400 : 80));

const P = (name: string) => `platinum:${name}` as Id;
/** Where a run plays: beside the grass, before the PC of a Pokémon Center, in a town. */
const PLACES = {
  grass: { zone: P('MAP_HEADER_ROUTE_202'), x: 178, z: 827, facing: 'up' },
  pc: { zone: P('MAP_HEADER_JUBILIFE_CITY_POKECENTER_1F'), x: 12, z: 4, facing: 'up' },
  town: { zone: P('MAP_HEADER_JUBILIFE_CITY'), x: 175, z: 745, facing: 'down' },
} as const;

/** A game at a place, as a save: a full party, every item, two boxes of Pokémon, the Pokédex and the Pokétch. */
async function saveAt(place: keyof typeof PLACES): Promise<SaveEnvelope> {
  const g = createGame({ packs: romPacks(romSlice().pack), ...(await loadEngine()), seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-12-24T14:05:00.000Z' });
  const { registries } = g;
  const { state } = g.snapshot();
  const { zone, x, z, facing } = PLACES[place];
  const failure = applySetupLine(state, { type: 'warp', zone, x, z, facing }, registries) ?? applySetupLine(state, { type: 'var', id: P('VAR_ROUTE_202_STATE'), value: 1 }, registries);
  if (failure) throw new Error(failure);
  const mon = (slot: number, name: string, level: number) => setupPokemon(state, registries, slot, P(`SPECIES_${name}`), level);
  state.party = [['PIPLUP', 18], ['NIDORAN_M', 12], ['STARLY', 9], ['BIDOOF', 7], ['SHINX', 11], ['KADABRA', 20]].map(([name, level], i) => mon(i, name as string, level as number));
  Object.assign(state.party[1]!, { status: 'poison', heldItem: P('ITEM_ORAN_BERRY') });
  state.party[2]!.hp = 0;
  for (const [i, name] of ['BUDEW', 'KRICKETOT', 'EEVEE', 'ONIX', 'GEODUDE', 'ZUBAT', 'PSYDUCK', 'ABRA', 'MACHOP'].entries()) state.boxes[i % 2]!.slots[i * 3] = mon(0, name, 5 + i);
  for (const id of registries.items.keys()) giveItem(state, registries, id, 3);
  const species = [...registries.species.keys()].filter((id) => id !== P('SPECIES_NONE') && id !== P('SPECIES_EGG'));
  Object.assign(state.pokedex, { obtained: true, seen: species.slice(0, 200), caught: species.filter((_, i) => i < 200 && i % 3) });
  state.poketch.enabled = true;
  for (const app of POKETCH_APPS) registerPoketchApp(state.poketch, poketchAppId('platinum', app), registries.poketchApps);
  state.registeredItem = P('ITEM_BICYCLE');
  state.registeredWheel = [P('ITEM_BICYCLE'), P('ITEM_OLD_ROD')];
  g.load({ format: 'lantern-nds-save', version: 1, savedAt: '2026-12-24T14:05:00.000Z', state } satisfies SaveEnvelope, 'arrival');
  for (let i = 0; i < 600 && !g.canSave(); i++) g.step({ held: [], pressed: [], touch: null });
  return g.save();
}

/** The save in the app's slot, and what this device has set. Any page of the test's server is open. */
async function device(page: Page, save: SaveEnvelope | null, stored: Record<string, string>): Promise<void> {
  await page.evaluate(
    ({ json, stored }) =>
      new Promise<void>((resolve, reject) => {
        for (const [k, v] of Object.entries(stored)) localStorage.setItem(k, v);
        if (!json) return resolve();
        const open = indexedDB.open('lantern-nds-saves', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(json, 'main');
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    { json: save && JSON.stringify(save), stored },
  );
}

const STARTS = ['title', 'new', 'field', 'menus', 'options', 'photo', 'battle', 'pc'] as const;
type Start = (typeof STARTS)[number];
/** The suite's own few runs, under a minute together. */
const SHORT = !SOAK && !process.env.OPENSINNOH_MONKEY_RUNS;
const SHORT_STARTS: Record<string, readonly Start[]> = { desktop: ['title', 'battle'], phone: ['field', 'menus'] };
/** Where each run plays; the first two have the title before them. */
const PLACE: Record<Start, keyof typeof PLACES> = { title: 'town', new: 'town', field: 'town', menus: 'town', options: 'town', photo: 'town', battle: 'grass', pc: 'pc' };

/** To what a run is about, from the field, as a player gets there. */
async function aim(start: Start, page: Page, monkey: Monkey, rng: Prng): Promise<void> {
  if (await page.evaluate(() => !!window.openSinnohTitle || !window.openSinnohApp || window.openSinnohApp.game.inBattle())) return;
  const wait = (ms: number) => monkey.press({ do: 'wait', ms });
  const app = () => page.evaluate(() => window.openSinnohApp!.game.app()?.app ?? null);
  if (start === 'photo') return void (await monkey.go(/hud-button\[Photo mode/));
  if (start === 'menus' || start === 'options') {
    if (!(await monkey.go(/hud-button\[Start menu/))) return;
    await wait(200);
    await monkey.go(start === 'options' ? /start-entry\[entry:5/ : /start-entry\[entry:[0-5]/);
    await wait(200);
    if (start === 'options') await monkey.go(/options-tab/);
    return;
  }
  if (start !== 'battle' && start !== 'pc') return;
  await monkey.press({ do: 'warp', ...PLACES[PLACE[start]] });
  for (let i = 0; i < 60; i++) {
    if (start === 'battle' ? await page.evaluate(() => window.openSinnohApp!.game.inBattle()) : (await app()) === 'storage') return;
    if (start === 'battle') await monkey.press({ do: 'key', code: i % 2 ? 'ArrowDown' : 'ArrowUp', ms: 500 });
    else {
      if (rng.below(4) === 0) await monkey.press({ do: 'key', code: 'ArrowDown', ms: 40 });
      await monkey.press({ do: 'key', code: 'KeyZ', ms: 40 });
      await wait(150);
    }
  }
}
const LOOKS = ['ds', 'subtle', 'cinematic'] as const;

for (const start of STARTS)
  for (let seed = FROM; seed < FROM + RUNS; seed++)
    test(`${start}, seed ${seed}`, async ({ page }, info) => {
      test.skip(SHORT && !SHORT_STARTS[info.project.name]!.includes(start), 'plays in the soak');
      test.setTimeout(SOAK || PRESSES > 300 ? 1_200_000 : 180_000);
      const touch = info.project.name === 'phone';
      const again = process.env.OPENSINNOH_MONKEY_REPLAY;
      const rng = new Prng(seed * 977 + start.length * 31 + (touch ? 7 : 0));
      await seedRomImport(page);
      const save = start === 'new' ? null : await saveAt(PLACE[start]);
      const look = LOOKS[(seed + start.length) % 3]!;
      const menus = seed % 2 ? 'modern' : 'original';
      await device(page, save, { 'lantern-nds:visual-style': look, 'lantern-nds:menu-style': menus, 'lantern-nds:options': JSON.stringify({ textSpeed: 2 }) });
      await prepare(page);
      const monkey = new Monkey(page, rng, touch);
      await page.goto('/');
      await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 60_000 });
      if (start !== 'title' && start !== 'new') {
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => window.openSinnohTitle?.focused === 'continue', undefined, { timeout: 60_000 });
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => !window.openSinnohTitle && (window.openSinnohApp?.ticks ?? 0) > 30 && !window.openSinnohApp!.sceneLoading(), undefined, { timeout: 60_000 });
      }
      const from = Date.now();
      try {
        if (again) for (const p of JSON.parse(readFileSync(again, 'utf8')) as Press[]) await monkey.make(p);
        else await monkey.play(PRESSES, () => aim(start, page, monkey, rng));
        if (!monkey.over) await monkey.home();
      } finally {
        mkdirSync(info.outputDir, { recursive: true });
        writeFileSync(info.outputPath('presses.json'), JSON.stringify(monkey.presses));
        console.log(JSON.stringify({ run: info.title, project: info.project.name, look, menus, s: Math.round((Date.now() - from) / 1000), presses: monkey.presses.length, visited: monkey.visited, faults: monkey.faults }));
        if (monkey.faults.length) await page.screenshot({ path: info.outputPath('fault.png'), timeout: 10_000 }).catch(() => undefined);
      }
      expect(monkey.faults).toEqual([]);
    });
