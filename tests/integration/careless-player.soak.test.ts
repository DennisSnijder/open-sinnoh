/** The careless player on the ROM (OPENSINNOH_NDS_ROM): from the story's checkpoints and at the desks it seldom finds. */
import { describe, expect, it } from 'vitest';
import type { Facing, SaveEnvelope } from '@opensinnoh/contracts';
import { ROM } from '../rom.ts';
import { CarelessPlayer } from './careless-player.ts';
import { chainAnchor, storyGame } from './checkpoints-anchors.ts';

/** How long each plays, and the first seed: OPENSINNOH_CARELESS_TICKS and OPENSINNOH_CARELESS_SEED for a longer hunt. */
const TICKS = Number(process.env.OPENSINNOH_CARELESS_TICKS ?? 200_000);
const FIRST = Number(process.env.OPENSINNOH_CARELESS_SEED ?? 1);
/** A longer hunt, or a busy machine. */
const TIMEOUT = 1_800_000;
const CHECKPOINTS = ['cp3', 'cp5', 'cp7', 'cp8', 'cp10', 'cp12', 'cp13', 'cp14', 'cp15-dw-cyrus', 'cp15', 'cp17', 'cp19', 'cp20', 'cp21c', 'cp22', 'cp23b'];
const DESKS: [string, string, number, number, Facing][] = [
  ['cp15', 'CONTEST_HALL_LOBBY', 17, 4, 'left'],
  ['cp15', 'CONTEST_HALL_LOBBY', 28, 4, 'left'],
  ['cp15', 'POFFIN_HOUSE', 10, 8, 'right'],
  ['cp15', 'GAME_CORNER', 9, 6, 'left'],
  ['cp20', 'JUBILIFE_CITY_POKECENTER_1F', 12, 4, 'up'],
  ['cp23b', 'BATTLE_TOWER', 15, 6, 'up'],
  ['cp23b', 'BATTLE_FACTORY', 21, 7, 'up'],
  ['cp23b', 'BATTLE_ARCADE', 14, 6, 'up'],
  ['cp23b', 'BATTLE_CASTLE', 6, 9, 'left'],
  ['cp23b', 'BATTLE_HALL', 7, 9, 'left'],
];

async function play(checkpoint: string, seed: number, desk?: [string, number, number, Facing]) {
  const game = storyGame(1);
  await game.loadBattleEngine();
  const save = JSON.parse(await chainAnchor(`${checkpoint}.replay`, 1)) as SaveEnvelope;
  const { date, hour, minute } = save.state.gameTime.now;
  game.setClock(date, `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
  if (desk) {
    const [zone, x, z, facing] = desk;
    Object.assign(save.state, { player: { zone: `platinum:MAP_HEADER_${zone}`, x, z, y: 0, facing }, objects: [], follower: null, partyFollower: null, playerState: 'walk', hasPartner: false });
  }
  game.load(save, desk && 'arrival');
  const player = new CarelessPlayer(game, seed);
  player.play(TICKS);
  const { zones, apps, battles, saves } = player.met;
  console.log(`${desk?.[0] ?? checkpoint}, seed ${seed}: ${zones.size} zones, ${battles} battles, ${saves} saves, ${[...apps].join(' ')}`);
  return player.met;
}

describe.skipIf(!ROM)('a careless player (OPENSINNOH_NDS_ROM)', () => {
  it.each(CHECKPOINTS.map((c, i) => [c, FIRST + i] as const))('from %s, seed %i', async (checkpoint, seed) => {
    expect((await play(checkpoint, seed)).saves).toBeGreaterThan(0);
  }, TIMEOUT);
  it.each(DESKS.map((d, i) => [d[1], FIRST + 100 + i, d] as const))('at %s, seed %i', async (_name, seed, [checkpoint, ...desk]) => {
    await play(checkpoint, seed, desk);
  }, TIMEOUT);
});
