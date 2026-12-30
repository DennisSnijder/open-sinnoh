/**
 * The start menu's objective in Johto (packs/johto/patches.json, `hgss:GAME`'s `objectives`; both ROMs), through the
 * whole story: each line comes when the story has told of it, in order, and none comes back. In Sinnoh it is Sinnoh's.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { checkReferences, loadGamePacks, ownTexts, type Game } from '@opensinnoh/game';
import { currentObjective } from '@opensinnoh/menus';
import { gameLanguage } from '@opensinnoh/services';
import { johtoPacks, playedEnd, playJohto } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { SOAK } from '../soak.ts';

/** The story's replays and the lines that come up in each (the first goes on with the last of the one before). */
const STORY: Record<string, string[]> = {
  'j1-trip': ['Elm', 'MrPokemon'],
  'j2-errand': ['ElmReturn', 'Violet', 'SproutTower', 'Falkner'],
  'j3-falkner': ['VioletOutside', 'Egg', 'Azalea'],
  'j4-hive': ['Kurt', 'SlowpokeWell', 'Bugsy', 'Goldenrod'],
  'j4-kurt': [],
  'j4-ilex': [],
  'j5-route34': ['RadioQuiz'],
  'j5-plain': ['Whitney', 'OddTree'],
  'j5-route35': [],
  'j6-rest': [],
  'j6-route36': ['Ecruteak'],
  'j6-tower': ['BurnedTower', 'Morty'],
  'j6-fog': ['Olivine'],
  'j7-olivine': ['Lighthouse'],
  'j7-lighthouse': ['SecretPotion'],
  'j7-storm': ['Chuck', 'Amphy'],
  'j7-mineral': ['Jasmine', 'LakeOfRage'],
  'j8-route42': [],
  'j8-lake': ['LakeStranger', 'SouvenirShop'],
  'j8-hideout': ['Hideout'],
  'j8-rockets': ['Pryce'],
  'j8-glacier': ['GymOutside', 'Uniform'],
  'j9-call': [],
  'j9-petrel': ['RadioTower', 'Petrel', 'Director'],
  'j9-underground': ['Archer'],
  'j9-takeover': ['Blackthorn'],
  'j9-route44': [],
  'j9-icepath': ['Clair'],
  'j10-gym': ['DragonsDen'],
  'j10-den': ['DenOutside', 'ElmPresent'],
  'j10-ring': ['KimonoGirls'],
  'j10-bell': ['BellTower'],
  'j10-hooh': ['Route27'],
  'j10-wing': [],
  'j10-lugia': [],
  'j11-coast': ['VictoryRoad'],
  'j11-victory': ['Will'],
  'j11-league': ['Koga', 'Bruno'],
  'j11-four': ['Karen', 'Lance'],
  'j11-ending': ['LanceDen'],
  'j11-shrine': ['Explore'],
};

const line = (game: Game) => currentObjective(game.state, game.registries)!.text;
const johto = (name: string) => `platinum:OpenSinnoh_Objective_Johto_${name}` as Id;

/** The lines a replay shows in Johto, tick by tick, as they come. A save's round trip (a reset, then its load) is no story. */
async function linesOf(file: string): Promise<Id[]> {
  const lines: Id[] = [];
  let playing = false;
  let hooked = false;
  const { result } = await playJohto(`${file}.replay`, 1, (game) => {
    playing = true;
    if (hooked) return;
    hooked = true;
    const tick = game.tick.bind(game);
    const reset = game.reset.bind(game);
    Object.assign(game, {
      tick: (...args: Parameters<typeof tick>) => {
        tick(...args);
        if (!playing || !game.state.player.zone.startsWith('hgss:')) return;
        const text = line(game);
        if (lines.at(-1) !== text) lines.push(text);
      },
      reset: (...args: Parameters<typeof reset>) => {
        playing = false;
        reset(...args);
      },
    });
  });
  expect(result.error, file).toBeUndefined();
  return lines;
}

describe.skipIf(!JOHTO_ROMS)('the objective through Johto (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  // The gate's only: the soak plays each replay's whole chain, and twice, so the lines would come again.
  it.skipIf(SOAK)('each line comes when the story has told of it, from the ship to the credits and after', async () => {
    let last: string[] = [];
    for (const [file, names] of Object.entries(STORY)) {
      expect(await linesOf(file), file).toEqual([...last, ...names].map(johto));
      last = [names.at(-1) ?? last[0]!];
    }
    // Every step was one of them.
    const { objectives } = loadGamePacks(Object.values(johtoPacks())).registries.gameTables.get('hgss:GAME' as Id)!;
    expect([...objectives!.steps.map((s) => s.text), objectives!.explore]).toEqual(Object.values(STORY).flat().map(johto));
  }, 1_800_000);

  it("the ship home brings Sinnoh's lines back", async () => {
    const game = await playedEnd('j11-ending.replay');
    expect(line(game)).toBe(johto('LanceDen'));
    const home = await playedEnd('j11-home.replay');
    expect(home.state.player.zone).toBe('platinum:MAP_HEADER_CANALAVE_CITY');
    expect(line(home)).not.toContain('Johto');
  }, 1_800_000);

  it("names only what the game has, in our words and the player's language", () => {
    const game = loadGamePacks(Object.values(johtoPacks()));
    expect(checkReferences(game).filter((d) => d.location.includes('objectives'))).toEqual([]);
    const { objectives } = game.registries.gameTables.get('hgss:GAME' as Id)!;
    const own = ownTexts('platinum', gameLanguage(game.registries));
    for (const { text, to } of objectives!.steps) {
      expect(game.registries.texts.get(text)!.text).toBe(own[text.replace('platinum:', '')]);
      // Sinnoh's Town Map has no Johto to mark.
      expect(to).toBeUndefined();
    }
  });
});
