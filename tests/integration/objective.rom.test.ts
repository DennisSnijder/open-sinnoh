/**
 * The start menu's objective (OpenSinnoh option `objective`, game own-objectives.ts) on the real ROM
 * (OPENSINNOH_NDS_ROM): a new game, then the end of every story checkpoint (its chain anchor on seed 1), each with
 * the objective the player has next.
 */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { gameDriver, ownTexts, runReplay } from '@opensinnoh/game';
import { currentObjective } from '@opensinnoh/menus';
import { gameLanguage } from '@opensinnoh/services';
import { ROM } from '../rom.ts';
import { resolveReplay } from '../rom-replays/sys-replays.ts';
import { readReplay } from './anchor-key.ts';
import { anchoredDriver, anchoredText, branchParent, chainAnchor, storyGame } from './checkpoints-anchors.ts';

const objective = (name: string) => `platinum:OpenSinnoh_Objective_${name}` as Id;

/** Each checkpoint's end and the objective it leaves (docs/testing.md "Story checkpoints"). */
const CHECKPOINTS: [string, string][] = [
  ['opening.replay', 'RowanLab'],
  ['cp2.replay', 'Parcel'],
  ['cp3.replay', 'Oreburgh'],
  ['cp4.replay', 'OreburghOutside'],
  ['cp5.replay', 'Eterna'],
  ['cp6.replay', 'Bicycle'],
  ['cp7.replay', 'Veilstone'],
  ['cp8.replay', 'Pastoria'],
  ['cp9.replay', 'GruntEscape'],
  ['cp10.replay', 'Canalave'],
  ['cp11.replay', 'LakeValor'],
  ['cp12.replay', 'Snowpoint'],
  ['cp13.replay', 'GalacticHq'],
  ['cp14.replay', 'SpearPillar'],
  ['cp15.replay', 'Sunyshore'],
  ['cp16.replay', 'VictoryRoad'],
  ['cp17.replay', 'Aaron'],
  ['cp18.replay', 'Cynthia'],
  ['cp19.replay', 'BattleZone'],
  ['cp20.replay', 'NationalDex'],
  ['cp21a.replay', 'NationalDex'],
  ['cp21f.replay', 'StarkMountain'],
  ['cp22.replay', 'Buck'],
  ['cp23a.replay', 'StarkDepths'],
  ['cp23b.replay', 'Explore'],
  ['cp24.replay', 'Explore'],
];

/** Every line shown up to the way to the sixth badge, as they come (RoarkMine only for who talks to the rival at the Gym's door, which the replay does not). */
const LINES = [
  'Downstairs', 'BarryOutside', 'VisitBarry', 'Route201', 'Starter', 'HomeToMom', 'ThankRowan', 'LakeVerity', 'RowanLab', 'MomParcel', 'Parcel', 'School', 'OreburghNext', 'Poketch', 'Oreburgh', 'OreburghGym', 'Roark',
  'OreburghOutside', 'EternaGym', 'WindworksPapa', 'WorksKey', 'Windworks', 'Eterna', 'Gardenia',
  'EternaBuilding', 'Bicycle', 'ExplorerKit', 'Hearthome', 'ContestHall', 'Fantina',
  'Veilstone', 'Maylene', 'VeilstoneOutside', 'Warehouse', 'Pastoria', 'Wake',
  'PastoriaOutside', 'GreatMarsh', 'GruntEscape', 'GruntChase', 'Psyduck', 'OldCharm', 'Celestic', 'Canalave',
];

describe.skipIf(!ROM)('the objective through the story (OPENSINNOH_NDS_ROM)', () => {
  it('a new game: go downstairs, in our words', () => {
    const game = storyGame(1);
    const o = currentObjective(game.state, game.registries)!;
    expect(o.text).toBe(objective('Downstairs'));
    // Our words in the ROM's language.
    const own = ownTexts('platinum', gameLanguage(game.registries));
    const words = (id: Id) => own[id.replace(/^platinum:/, '')];
    expect(game.registries.texts.get(o.title)?.text).toBe(words(o.title));
    expect(game.registries.texts.get(o.text)?.text).toBe(words(o.text));
    expect(words(o.text)).toMatch(/\S/);
    // The Town Map marks its destination.
    expect(o.to).toBe('platinum:MAP_HEADER_TWINLEAF_TOWN');
  });

  it('up to Canalave, each line comes when the story has told of it', async () => {
    const seen: Id[] = [];
    let start: string | null = null;
    for (const file of ['cp4.replay', 'cp5.replay', 'cp6.replay', 'cp7.replay', 'cp8.replay', 'cp9.replay', 'cp10.replay']) {
      const game = storyGame(1);
      const tick = game.tick.bind(game);
      Object.assign(game, {
        tick: (...args: Parameters<typeof tick>) => {
          tick(...args);
          const { text } = currentObjective(game.state, game.registries)!;
          if (seen.at(-1) !== text) seen.push(text);
        },
      });
      const driver = gameDriver(game);
      const parent = branchParent(file);
      const result = await runReplay(start && parent ? anchoredDriver(driver, start) : driver, parent ? anchoredText(file, parent) : readReplay(file), { registries: game.registries, seed: 1, name: file, repeat: false, resolve: resolveReplay });
      expect(result.error).toBeUndefined();
      start = await chainAnchor(file, 1);
    }
    expect(seen.map((id) => id.replace('platinum:OpenSinnoh_Objective_', ''))).toEqual(LINES);
  }, 1_800_000);

  it('each checkpoint ends with the next story beat as the objective', async () => {
    const seen: [string, Id][] = [];
    for (const [file] of CHECKPOINTS) {
      const game = storyGame(1);
      game.load(JSON.parse(await chainAnchor(file, 1)));
      seen.push([file, currentObjective(game.state, game.registries)!.text]);
    }
    expect(seen).toEqual(CHECKPOINTS.map(([file, name]) => [file, objective(name)]));
  }, 1_800_000);
});
