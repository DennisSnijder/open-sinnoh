/**
 * The DS's own particles in the menus' scenes on the real ROM (OPENSINNOH_NDS_ROM): an Egg's shards and sparkles, each crack
 * waiting for the last one's to go; Manaphy's light; the party's bursts as Giratina and Shaymin change form.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CLOCK, type Id, type Pokemon } from '@opensinnoh/core';
import { DEFAULT_DEVICE_OPTIONS, setupPokemon, type AppHost, type HatchView, type PartyView } from '@opensinnoh/contracts';
import { CountingStubLog } from '@opensinnoh/game';
import { createApp, MenuText } from '@opensinnoh/menus';
import { ROM } from '../rom.ts';
import { storyGame } from './checkpoints-anchors.ts';
import { partyScreen } from '../../packages/menus/src/party.ts';

const P = (s: string) => `platinum:${s}` as Id;

function setup(species: string, change: (m: Pokemon) => void = () => {}) {
  const { registries, state } = storyGame(1);
  state.party = [];
  const mon = setupPokemon(state, registries, 0, P(`SPECIES_${species}`), 30, [P('MOVE_TACKLE')]);
  change(mon);
  state.party = [mon];
  const heard: string[] = [];
  const sound = { playCry: () => void heard.push('cry'), cryPlaying: () => false, waitFanfare: () => false, playSe: (id: Id) => void heard.push(id), playCutsceneBgm: () => {}, replaceBgm: () => {}, playEffectiveForZone: () => {}, playFanfare: () => {}, stopBgm: () => {} } as unknown as NonNullable<AppHost['sound']>;
  const host: AppHost = { sound, options: () => ({ ...DEFAULT_DEVICE_OPTIONS }), setOption: () => {}, save: () => {}, fieldMoveCheck: () => null, useFieldMove: () => {}, fieldItemCheck: () => null, useFieldItem: () => {}, clock: () => DEFAULT_CLOCK };
  const log = new CountingStubLog(() => {});
  return { registries, state, mon, heard, host, log };
}

const idle = { held: [], pressed: [], tapped: [] } as never;

describe.skipIf(!ROM)('the scenes’ particles (OPENSINNOH_NDS_ROM)', () => {
  const hatch = (species: string) => {
    const g = setup(species);
    const app = createApp({ app: 'hatch', slot: 0 }, g);
    const frames: HatchView[] = [];
    for (let i = 0; i < 1000; i++) {
      app.step(idle);
      const v = app.view() as HatchView;
      frames.push(structuredClone(v));
      if (v.message) return { frames, heard: g.heard };
    }
    throw new Error('the Egg does not hatch');
  };

  it('an Egg: shards at each crack, the next one once they are gone, then the burst with its sparkles', () => {
    const { frames, heard } = hatch('PICHU');
    const bursts = frames.reduce<{ from: number; to: number; textures: Set<number>; egg: number | null }[]>((all, f, i) => {
      if (!f.particles.length) return all;
      const last = all.at(-1);
      if (last?.to === i - 1) last.to = i;
      else all.push({ from: i, to: i, textures: new Set(), egg: f.egg?.frame ?? null });
      for (const p of f.particles) all.at(-1)!.textures.add(p.cell);
      return all;
    }, []);
    expect(bursts.map((b) => b.egg)).toEqual([3, 4, 5]);
    expect(bursts[2]!.textures.size).toBeGreaterThan(1);
    // The egg stands still while a crack's shards fall.
    for (const b of bursts.slice(0, 2)) expect(frames[b.to]!.egg).toMatchObject({ x: 128, y: 120 });
    expect(heard).toEqual(['EGG01', 'EGG01', 'EGG01', 'EGG01', 'BOWA3'].map((n) => P(`SEQ_SE_DP_${n}`)).concat('cry' as never));
  });

  it('Manaphy: no egg to crack, its own light for 160 ticks, then the white', () => {
    const { frames, heard } = hatch('MANAPHY');
    expect(frames.every((f) => f.egg === null)).toBe(true);
    const white = frames.findIndex((f) => f.white > 0);
    expect(white).toBeGreaterThanOrEqual(160);
    expect(white).toBeLessThan(165);
    expect(frames.slice(10, 150).every((f) => f.particles.length > 0)).toBe(true);
    expect(heard).toEqual([...['W278', 'W080C', 'W361'].map((n) => P(`SEQ_SE_DP_${n}`)), 'cry']);
  });

  it.each([
    ['GIRATINA', 'ITEM_GRISEOUS_ORB', 65, 'SEQ_SE_PL_W467109'],
    ['SHAYMIN', 'ITEM_GRACIDEA', 35, 'SEQ_SE_PL_W363'],
  ])('%s changes form in the party under its particles', (species, item, at, se) => {
    const g = setup(species, (m) => (m.fatefulEncounter = true));
    g.state.bag[g.registries.items.get(P(item))!.pocket!] = [{ item: P(item), count: 1 }] as never;
    g.state.gameTime.now = { ...g.state.gameTime.now, hour: 12 };
    const screen = partyScreen({ ...g, text: new MenuText(g.registries) } as never, { kind: species === 'SHAYMIN' ? 'use' : 'give', item: P(item) });
    // As the app stack does: the screen's tick, then its message's.
    const step = () => {
      screen.tick!(idle);
      if (screen.dialog!.printing) screen.dialog!.print(idle);
    };
    screen.input({ button: 'a' });
    for (let i = 0; i < 1000 && !(screen.view() as PartyView).burst; i++) {
      step();
      if ((screen.view() as PartyView).message?.waiting) screen.dialog!.input({ button: 'a' });
    }
    const views: PartyView[] = [];
    for (let v = screen.view() as PartyView; v.burst; v = screen.view() as PartyView) {
      views.push(v);
      if (views.length > 400) throw new Error('the burst does not end');
      step();
    }
    expect(views[0]!.burst).toMatchObject({ slot: 0 });
    const changed = views.findIndex((v) => v.slots[0]!.form === 1);
    expect(Math.abs(changed - at)).toBeLessThan(2);
    expect(views.filter((v) => v.burst!.particles.length).length).toBeGreaterThan(at);
    expect(g.heard).toContain(P(se));
    expect(g.heard.at(-1)).toBe('cry');
    step();
    expect((screen.view() as PartyView).message).not.toBeNull();
  });
});
