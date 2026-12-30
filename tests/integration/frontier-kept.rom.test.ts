/**
 * A Battle Frontier challenge the page is closed in, where a player would look for something in it (frontier-kept.ts):
 * a lost battle, a battle begun again and again, a whole round, and what happens without the kept place.
 */
import { describe, expect, it } from 'vitest';
import type { FrontierRun, SaveEnvelope } from '@opensinnoh/contracts';
import { SaveError } from '@opensinnoh/game';
import { atEveryPlace, make, outcome, playChallenge, type Step } from './frontier-kept.ts';

const SPLASH = ['MAGIKARP', 'CATERPIE', 'WEEDLE'].map((mon, i) => `party ${i} platinum:SPECIES_${mon} 20 platinum:MOVE_SPLASH`).join('\n');
const STRONG = `party 0 platinum:SPECIES_GARCHOMP 100 platinum:MOVE_EARTHQUAKE platinum:MOVE_DRAGON_CLAW platinum:MOVE_FIRE_FANG platinum:MOVE_CRUNCH
party 1 platinum:SPECIES_METAGROSS 100 platinum:MOVE_METEOR_MASH platinum:MOVE_EARTHQUAKE platinum:MOVE_ZEN_HEADBUTT platinum:MOVE_BULLET_PUNCH
party 2 platinum:SPECIES_SALAMENCE 100 platinum:MOVE_DRAGON_CLAW platinum:MOVE_EARTHQUAKE platinum:MOVE_FLAMETHROWER platinum:MOVE_AERIAL_ACE`;
const TOWER = 'warp platinum:MAP_HEADER_BATTLE_TOWER 15 6 up';
const ENTER: Step[] = [{ menu: 0 }, { menu: 0 }, { app: 'party', keys: ['slot:0', 'menu:0', 'slot:1', 'menu:0', 'slot:2', 'menu:0', 'confirm'] }, { yes: true }, { yes: true }];
const FACILITIES: Record<string, string> = {
  TOWER,
  FACTORY: 'warp platinum:MAP_HEADER_BATTLE_FACTORY 21 7 up',
  HALL: 'warp platinum:MAP_HEADER_BATTLE_HALL 7 9 left',
  CASTLE: 'warp platinum:MAP_HEADER_BATTLE_CASTLE 6 9 left',
  ARCADE: 'warp platinum:MAP_HEADER_BATTLE_ARCADE 14 6 up',
};

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('A Frontier challenge the page is closed in (OPENSINNOH_NDS_ROM)', () => {
  it('a battle lost is lost once it is decided, before it is seen; until then it starts over, however often', () => {
    const steps: Step[] = [...ENTER, { battle: 0 }, { yes: false }];
    const setup = `${SPLASH}\n${TOWER}`;
    const whole = playChallenge(setup, steps);
    let decided = 0;
    const cut = playChallenge(setup, steps, {
      kill: ({ game, kills, sincePoint }) => {
        const end = game.battle?.ending();
        if (end) {
          expect(end.outcome).toBe('lost');
          // Its last Pokémon still stands on the screen.
          expect(game.battle!.view().battlers.find((b) => b.side === 'player')!.hp).toBeGreaterThan(0);
          decided++;
          return true;
        }
        // Closed in the battle five times over, a little later each time.
        return kills < 5 && game.battle !== null && sincePoint > 200 * (kills + 2);
      },
    });
    expect(cut.kills).toBe(6);
    expect(decided).toBe(1);
    expect(outcome(cut)).toEqual(outcome(whole));
  }, 600000);

  it('a whole round: seven battles, its Battle Points and its save', () => {
    const steps: Step[] = [...ENTER, ...Array.from({ length: 6 }, (): Step[] => [{ battle: 'win' }, { menu: 0 }]).flat(), { battle: 'win' }, { yes: false }];
    const setup = `${STRONG}\n${TOWER}`;
    const whole = playChallenge(setup, steps);
    expect(whole.state.frontier).toMatchObject({ bp: 3, towerStreaks: [{ record: 7, latest: 7 }, {}, {}, {}, {}] });
    expect(outcome(playChallenge(setup, steps, { kill: atEveryPlace(40) }))).toEqual(outcome(whole));
  }, 600000);

  it('a point whose scripts have changed since, or that another version wrote, is refused like a damaged save', () => {
    const points: SaveEnvelope[] = [];
    playChallenge(`${STRONG}\n${TOWER}`, [...ENTER, { battle: 'forfeit' }, { yes: false }], {
      kill: ({ game, sincePoint }) => {
        // The idle field's points, every 15th tick, are no challenge's: whether one falls in here depends on how long the texts are.
        const moment = game.challengeMoment();
        if (sincePoint === 0 && moment) points.push(moment.save());
        return false;
      },
    });
    const inRoom = points.find((p) => p.state.frontier!.run!.scene)!;
    const refusal = (change: (run: FrontierRun) => void) => {
      const point = structuredClone(inRoom);
      change(point.state.frontier!.run!);
      return () => make(1, () => {}).load(point);
    };
    expect(refusal(() => {})).not.toThrow();
    expect(refusal((run) => run.version++)).toThrow(SaveError);
    expect(refusal((run) => run.scene!.context.at.pc++)).toThrow(SaveError);
    expect(refusal((run) => (run.script!.contexts[0]!.at.label = 'platinum:Gone' as never))).toThrow(SaveError);
  });

  for (const [name, warp] of Object.entries(FACILITIES)) {
    it(`${name}: without the kept place CONTINUE is the save from before the challenge, and the lobby ends it (the DS)`, () => {
      const enter: Step[] = name === 'TOWER' ? ENTER : name === 'FACTORY' ? [{ menu: 0 }, { menu: 0 }, { yes: true }, { yes: true }] : [{ menu: 0 }, { app: 'party', keys: [...(name === 'HALL' ? [] : ['slot:0', 'menu:0', 'slot:1', 'menu:0']), 'slot:2', 'menu:0', 'confirm'] }, { yes: true }, { yes: true }];
      const cut = playChallenge(`${STRONG}\n${warp}`, enter, { kept: false, kill: ({ game, kills, sincePoint }) => kills === 0 && !!game.scripts.view().frontier && sincePoint > 60 });
      expect(cut.kills).toBe(1);
      expect(cut.said.length).toBeGreaterThan(0);
      expect(cut.state.party).toEqual(cut.party);
      expect(cut.state.vars[`platinum:VAR_BATTLE_${name}_LOBBY_LOAD_ACTION`]).toBeUndefined();
    });
  }
});
