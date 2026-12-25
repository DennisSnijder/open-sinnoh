/** What each map change's fades do (decomp unk_02056B30.c, ov5_021D431C.c, field_map_change.c) and how the music goes with them. */
import { describe, expect, it } from 'vitest';
import type { Facing, Registries } from '@opensinnoh/contracts';
import { f, newState, pos, registries, setup, type Harness } from './testing.ts';

/** The fixture's maps with a mouth between TERRAIN (3,28) and the GROTTO (16,27), and a way out of the ROOM without a door, at (12,16). */
function maps(edit: (regs: Registries) => void = () => {}): Registries {
  const regs = { ...structuredClone(registries), tileBehaviors: new Map(registries.tileBehaviors) };
  const behaviour = (name: string, sourceIndex: number, zone: string, x: number, z: number) => {
    // A number names one record: ours stands in for the fixture's of that number.
    for (const b of regs.tileBehaviors.values()) if (b.sourceIndex === sourceIndex) regs.tileBehaviors.delete(b.id);
    regs.tileBehaviors.set(f(name), { id: f(name), sourceIndex, name });
    const m = regs.matrices.get(regs.zones.get(f(zone))!.matrix)!;
    regs.chunks.get(m.chunks[Math.floor(z / 32) * m.width + Math.floor(x / 32)]!)!.tiles[(x % 32) + (z % 32) * 32] = sourceIndex;
  };
  behaviour('WARP_NORTH', 0x6e, 'TERRAIN', 3, 28);
  behaviour('WARP_SOUTH', 0x6f, 'GROTTO', 16, 27);
  regs.zones.get(f('TOWN'))!.events.warps.push({ x: 12, z: 16, toZone: f('ROOM'), toWarp: 0 });
  edit(regs);
  return regs;
}

/** Runs to the end of a map change: one entry a tick, `<color><closed sixths><shape>`, + the player's, the camera's and the map's state. */
function watch(g: Harness, start: () => void) {
  const seen: { fade: string; zone: string; hidden: boolean; fov: number; z: number; song: string | null }[] = [];
  const look = () => {
    const [v, fade] = [g.world.view(), g.world.fadeState()];
    seen.push({
      fade: fade ? `${fade.color} ${Math.round(fade.alpha * 6)}${fade.shape ? ` ${fade.shape}` : ''}` : '',
      zone: g.state.player.zone.slice('fixture:'.length),
      hidden: !v.actors[0]!.visible,
      fov: Math.round(((v.cameraFov?.cur ?? 0) * 65536) / 720),
      z: g.state.player.z,
      song: g.audio.currentBgm()?.slice('fixture:'.length) ?? null,
    });
  };
  start();
  look();
  for (let i = 0; i < 200 && !g.world.idle(); i++) {
    g.tick();
    look();
  }
  expect(g.world.idle()).toBe(true);
  return seen;
}
/** Holds `dir` until a warp starts. */
const walkInto = (g: Harness, dir: Facing) => {
  for (let i = 0; i < 40 && g.world.warpDone(); i++) g.tick([dir]);
  expect(g.world.warpDone()).toBe(false);
};
/** The first `n` ticks on the new map, from the one that loads it. */
const after = <T>(seen: { zone: string }[], zone: string, pick: (s: never) => T, n: number) => seen.slice(seen.findIndex((s) => s.zone === zone)).slice(0, n).map((s) => pick(s as never));

/** Out of the ROOM by its mat at (15,19), facing `facing` on arrival at the mouth without a door. */
const leaveRoom = (facing: Facing) => {
  const g = setup(newState('ROOM', 15, 19, 'down'), { regs: maps((r) => { r.zones.get(f('ROOM'))!.events.warps[0]!.toWarp = 1; }) });
  return { g, seen: watch(g, () => (g.world as unknown as { startWarp(zone: string, x: number, z: number, facing: Facing, event: boolean, warp: number): void }).startWarp(f('TOWN'), 12, 16, facing, true, 1)) };
};

describe('entrances', () => {
  it('into a cave a circle closes on the player, the camera one step in beside it; the cave only brightens', () => {
    const g = setup(newState('TERRAIN', 3, 29, 'up'), { regs: maps() });
    const seen = watch(g, () => walkInto(g, 'up'));
    expect(seen.filter((s) => s.zone === 'TERRAIN').map((s) => s.fade)).toEqual(['black 1 circle', 'black 2 circle', 'black 3 circle', 'black 4 circle', 'black 5 circle']);
    expect(seen.filter((s) => s.zone === 'TERRAIN').map((s) => s.fov)).toEqual([-12, -12, -12, -12, -12]);
    expect(after(seen, 'GROTTO', (s: { fade: string }) => s.fade, 7)).toEqual(['black 6', 'black 5', 'black 4', 'black 3', 'black 2', 'black 1', '']);
    expect(seen.every((s) => s.zone !== 'GROTTO' || (s.fov === 0 && !s.hidden))).toBe(true);
    // Facing north, no step.
    expect(pos(g.state)).toEqual([f('GROTTO'), 16, 27, 'up']);
  });

  it('out of a cave all goes white with the player gone and the camera closing in; the way out clears as the player walks a step south', () => {
    const g = setup(newState('GROTTO', 16, 26, 'down'), { regs: maps() });
    const seen = watch(g, () => walkInto(g, 'down'));
    const cave = seen.filter((s) => s.zone === 'GROTTO');
    expect(cave.map((s) => s.fade)).toEqual(['white 1', 'white 2', 'white 3', 'white 4', 'white 5']);
    expect(cave.map((s) => s.fov)).toEqual([-12, -24, -36, -48, -60]);
    expect(cave.every((s) => s.hidden)).toBe(true);
    expect(after(seen, 'TERRAIN', (s: { fade: string; fov: number }) => `${s.fade} ${s.fov}`, 7)).toEqual(['white 6 -96', 'white 5 -80', 'white 4 -64', 'white 3 -48', 'white 2 -32', 'white 1 -16', ' 0']);
    expect(seen.every((s) => s.zone !== 'TERRAIN' || !s.hidden)).toBe(true);
    expect(pos(g.state)).toEqual([f('TERRAIN'), 3, 29, 'down']);
    // The white is this one's alone.
    g.world.warp(f('ROOM'), 14, 16, 'up');
    g.tick();
    expect(g.world.fadeState()).toEqual({ color: 'black', alpha: 1 / 6 });
  });

  it.each([['up', 'top'], ['left', 'left'], ['right', 'right']] as const)('out of a building facing %s the picture opens from the %s, the camera waiting for it', (facing, side) => {
    const { g, seen } = leaveRoom(facing);
    expect(seen.filter((s) => s.zone === 'ROOM').map((s) => s.fade)).toEqual(['', 'black 1', 'black 2', 'black 3', 'black 4', 'black 5']);
    expect(after(seen, 'TOWN', (s: { fade: string }) => s.fade, 7)).toEqual([`black 6 ${side}`, `black 5 ${side}`, `black 4 ${side}`, `black 3 ${side}`, `black 2 ${side}`, `black 1 ${side}`, '']);
    expect(after(seen, 'TOWN', (s: { fov: number }) => s.fov, 12)).toEqual([-96, -80, -80, -80, -80, -80, -80, -64, -48, -32, -16, 0].slice(0, seen.filter((s) => s.zone === 'TOWN').length));
    expect(seen.some((s) => s.hidden)).toBe(false);
    expect(pos(g.state)).toEqual([f('TOWN'), 12, 16, facing]);
  });

  it('facing south the player stays out of sight until the picture has opened from the bottom, then walks out', () => {
    const { g, seen } = leaveRoom('down');
    expect(after(seen, 'TOWN', (s: { fade: string; hidden: boolean }) => `${s.fade} ${s.hidden}`, 7)).toEqual([...[6, 5, 4, 3, 2, 1].map((n) => `black ${n} bottom true`), ' false']);
    expect(pos(g.state)).toEqual([f('TOWN'), 12, 17, 'down']);
  });

  it('into a building or deeper into a cave nothing sweeps or zooms, but a player facing south still walks out of the way', () => {
    const g = setup(newState('ROOM', 15, 19, 'down'), { regs: maps((r) => { r.zones.get(f('TOWN'))!.mapType = 'indoors'; r.zones.get(f('ROOM'))!.events.warps[0]!.toWarp = 1; }) });
    const seen = watch(g, () => g.hold(['down'], 1));
    expect(seen.every((s) => s.fov === 0 && !/[a-z]$/.test(s.fade))).toBe(true);
    expect(after(seen, 'TOWN', (s: { hidden: boolean }) => s.hidden, 7)).toEqual([true, true, true, true, true, true, false]);
    expect(pos(g.state)).toEqual([f('TOWN'), 12, 17, 'down']);
  });

  it('nobody walks into a wall, nor off a ladder', () => {
    for (const block of [true, false]) {
      const g = setup(newState('ROOM', 15, 19, 'down'), { regs: maps((r) => {
        r.zones.get(f('ROOM'))!.events.warps[0]!.toWarp = 1;
        const tiles = r.chunks.get(r.matrices.get(r.zones.get(f('TOWN'))!.matrix)!.chunks[0]!)!.tiles;
        if (block) tiles[12 + 17 * 32] = 0x8000;
        else {
          (r.tileBehaviors as Map<string, unknown>).set(f('LADDER_DOWN'), { id: f('LADDER_DOWN'), sourceIndex: 0x3f, name: 'LADDER_DOWN' });
          tiles[12 + 16 * 32] = 0x3f;
        }
      }) });
      const seen = watch(g, () => g.hold(['down'], 1));
      expect(seen.some((s) => s.hidden)).toBe(false);
      expect(pos(g.state)).toEqual([f('TOWN'), 12, 16, 'down']);
    }
  });
});

describe('a map change and the music', () => {
  /** The fixture's cave with the town's song: the way out changes it. */
  const songs = () => maps((r) => { r.zones.get(f('GROTTO'))!.music = { day: f('SEQ_TOWN'), night: f('SEQ_TOWN') }; });
  const out = (g: Harness) => watch(g, () => walkInto(g, 'down'));

  it('another song: the old one fades out over 40 ticks from the start, the map waits closed for that, and the new one starts as it opens', () => {
    const g = setup(newState('GROTTO', 16, 26, 'down'), { regs: songs(), music: true });
    expect(g.audio.currentBgm()).toBe(f('SEQ_TOWN'));
    const seen = out(g);
    const opened = seen.findIndex((s) => s.zone === 'TERRAIN' && s.fade === 'white 5');
    expect(seen.filter((s) => s.fade === 'white 6').length).toBeGreaterThan(30);
    expect(opened).toBeGreaterThanOrEqual(40);
    expect(opened).toBeLessThanOrEqual(43);
    expect(seen.slice(0, opened - 1).every((s) => s.song === 'SEQ_TOWN')).toBe(true);
    expect(seen[opened]!.song).toBe('SEQ_ROUTE');
    expect(pos(g.state)).toEqual([f('TERRAIN'), 3, 29, 'down']);
  });

  it('the same song plays on and nothing waits', () => {
    const g = setup(newState('GROTTO', 16, 26, 'down'), { regs: maps(), music: true });
    const seen = out(g);
    expect(seen.filter((s) => s.fade === 'white 6')).toHaveLength(1);
    expect(seen.every((s) => s.song === 'SEQ_ROUTE')).toBe(true);
    expect(g.audio.fadeActive()).toBe(false);
  });

  it('no song, a fixed one, and a fanfare still holding its music do not hold the map', () => {
    const silent = setup(newState('GROTTO', 16, 26, 'down'), { regs: songs(), music: true });
    silent.audio.stopBgm();
    expect(out(silent).filter((s) => s.fade === 'white 6')).toHaveLength(1);

    const fixed = setup(newState('GROTTO', 16, 26, 'down'), { regs: songs(), music: true });
    fixed.audio.setBgmFixed(true);
    expect(out(fixed).filter((s) => s.fade === 'white 6')).toHaveLength(1);
    expect(fixed.audio.currentBgm()).toBe(f('SEQ_TOWN'));

    const fanfare = setup(newState('GROTTO', 16, 26, 'down'), { regs: songs(), music: true });
    fanfare.audio.playFanfare([...registries.sequences.values()].find((s) => s.sourceIndex === 1100)!.id);
    expect(out(fanfare).at(-1)!.song).toBe('SEQ_ROUTE');
  });

  it('a song the new map brings back after all starts again', () => {
    const g = setup(newState('GROTTO', 16, 26, 'down'), { regs: songs(), music: true });
    const field = g.audio.fieldBgm.bind(g.audio);
    walkInto(g, 'down');
    g.audio.fieldBgm = () => f('SEQ_TOWN');
    const sent: string[] = [];
    g.audio.output = { send: (c) => void (c.op === 'start' && sent.push(c.seq)) };
    g.settle();
    g.audio.fieldBgm = field;
    expect(sent).toContain(f('SEQ_TOWN'));
  });
});

describe('scripted warps', () => {
  it('under a screen the script has closed: no sound and no fade, and the script opens it', () => {
    const g = setup(newState('ROOM', 14, 16), { regs: maps() });
    g.scripts.hold = true;
    g.scripts.start({ label: f('Any'), zone: f('ROOM'), source: 'object' });
    g.world.fade('out', 6, 'white');
    g.hold([], 6);
    const sounds: number[] = [];
    g.audio.output = { send: (c) => void (c.op === 'start' && sounds.push(registries.sequences.get(c.seq)?.sourceIndex ?? -1)) };
    g.world.warp(f('TOWN'), 10, 13, 'down');
    for (let i = 0; i < 20 && !g.world.warpDone(); i++) g.tick();
    expect(g.world.warpDone()).toBe(true);
    g.hold([], 30);
    expect(g.world.fadeState()).toEqual({ color: 'white', alpha: 1 });
    expect(sounds).not.toContain(1539);
    g.world.fade('in', 6, 'white');
    g.hold([], 6);
    expect(g.world.fadeState()).toBeNull();
    // A script that ends without opening it: the screen opens by itself.
    g.world.fade('out', 0, 'black');
    g.world.warp(f('ROOM'), 14, 16, 'up');
    g.hold([], 5);
    expect(g.world.fadeState()?.alpha).toBe(1);
    g.scripts.finish();
    g.hold([], 12);
    expect(g.world.fadeState()).toBeNull();
  });

  it('over an open screen it goes as FieldTask_ChangeMap: black out and in', () => {
    const g = setup(newState('ROOM', 14, 16), { regs: maps() });
    const seen = watch(g, () => g.world.warp(f('TOWN'), 12, 16, 'down'));
    expect(seen.slice(1, 13).map((s) => s.fade)).toEqual([1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1].map((n) => `black ${n}`).concat(''));
    // No step out: that is the entrances' own.
    expect(pos(g.state)).toEqual([f('TOWN'), 12, 16, 'down']);
  });
});

it('a save made on a mouth or a mat goes on from there', () => {
  const g = setup(newState('TERRAIN', 3, 28, 'down'), { regs: maps(), entry: 'load' });
  expect(pos(g.state)).toEqual([f('TERRAIN'), 3, 28, 'down']);
  // It stands on the mouth, as a save from before the step south: off it and back on.
  g.hold(['down'], 8);
  walkInto(g, 'up');
  g.settle();
  expect(pos(g.state)).toEqual([f('GROTTO'), 16, 27, 'up']);
  // Straight back out, and a step from the mouth.
  walkInto(g, 'down');
  g.settle();
  expect(pos(g.state)).toEqual([f('TERRAIN'), 3, 29, 'down']);
});
