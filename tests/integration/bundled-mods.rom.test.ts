/**
 * The bundled mods on together, headless (both ROMs): Aurora Isle, the Fogbound Valley and Johto load in any order the player
 * turned them on in, and on Canalave City's dock each boat still sails with the others' people there.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readPackFolder } from '@opensinnoh/core';
import { gameDriver, loadGamePacks } from '@opensinnoh/game';
import { johtoGame, johtoPacks, playedEnd, readJohtoReplay, resolveJohtoReplay, savedGame } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { runReplay } from '../replay.ts';
import { anchoredDriver, chainAnchor } from './checkpoints-anchors.ts';

const CANALAVE = 'platinum:MAP_HEADER_CANALAVE_CITY';
const folder = (id: string) => join(import.meta.dirname, `../../packs/${id}`);
const bundled = (id: string) => readPackFolder((p) => (existsSync(join(folder(id), p)) ? readFileSync(join(folder(id), p), 'utf8') : undefined), `packs/${id}`);

describe.skipIf(!JOHTO_ROMS)('the bundled mods on together (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  const aurora = bundled('aurora-isle');
  const fogbound = bundled('fogbound-valley');
  const all = () => {
    const { platinum, hgss, johto } = johtoPacks();
    return [platinum, hgss, johto, aurora, fogbound];
  };

  it('load in either order, with everyone on the dock', () => {
    const [platinum, hgss, johto] = all() as [never, never, never];
    for (const packs of [all(), [platinum, hgss, fogbound, aurora, johto]]) {
      const labels = loadGamePacks(packs).registries.zones.get(CANALAVE)!.events.objects.map((o) => o.label);
      expect(labels).toEqual(expect.arrayContaining(['johto:Canalave_Sailor', 'aurora-isle:Canalave_Halvard']));
    }
  });

  it("Aurora Isle's quest plays from the dock and back", async () => {
    const game = johtoGame(1, all());
    const quest = readFileSync(join(folder('aurora-isle'), 'replays/quest.replay'), 'utf8').replace(/^party .*\n/gm, '');
    const result = await runReplay(anchoredDriver(gameDriver(game), await chainAnchor('cp11.replay', 1)), quest, { registries: game.registries, seed: 1 });
    expect(result.error).toBeUndefined();
    expect(game.state.player).toMatchObject({ zone: CANALAVE, x: 44, z: 750 });
  }, 600_000);

  it("the ship home after Johto's League, and the friend on the dock", async () => {
    const start = savedGame(await playedEnd('j11-ending.replay'));
    const game = johtoGame(1, all());
    const home = readJohtoReplay('j11-home.replay').replace(/^from .*$/m, '');
    const result = await runReplay(anchoredDriver(gameDriver(game), JSON.stringify(start)), home, { registries: game.registries, seed: 1, resolve: resolveJohtoReplay });
    expect(result.error).toBeUndefined();
    expect(game.state.player.zone).toBe(CANALAVE);
  }, 900_000);
});
