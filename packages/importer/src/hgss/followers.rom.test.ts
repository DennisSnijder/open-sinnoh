import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { keptHgssImport } from '../../../../tests/hgss-rom.ts';
import { HGSS_PLAYER_SPRITES, type BillboardSprite, type FollowerSprite, type FollowerTalk } from '@opensinnoh/contracts';
import { importHgssAddon, platinumSpeciesOf, type HgssAddonResult } from './followers.ts';

const romPath = process.env.OPENSINNOH_HGSS_ROM;

describe.skipIf(!romPath)('HGSS follower add-on import (OPENSINNOH_HGSS_ROM)', () => {
  let r: HgssAddonResult;
  beforeAll(async () => {
    r = await keptHgssImport('addon-result', () => importHgssAddon(new Uint8Array(readFileSync(romPath!)), platinumSpeciesOf));
  }, 120_000);

  it('gives every species a set: 566 sets with forms and female sets, shiny sprites, 31 large', () => {
    const followers = r.pack.registries.followers as unknown as FollowerSprite[];
    expect(followers).toHaveLength(566);
    expect(new Set(followers.map((f) => f.species)).size).toBe(493);
    expect(followers.filter((f) => f.gender === 'female')).toHaveLength(12);
    expect(followers.filter((f) => f.species === 'platinum:SPECIES_UNOWN')).toHaveLength(28);
    expect(followers.filter((f) => f.species === 'platinum:SPECIES_ROTOM').map((f) => f.form)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(followers.filter((f) => f.size === 'large')).toHaveLength(31);
    expect(followers.every((f) => f.shiny && f.animation === 'loop')).toBe(true);
    const keys = new Set(followers.map((f) => `${f.species}#${f.form}#${f.gender ?? 'any'}`));
    expect(keys.size).toBe(566);
  });

  it('writes a normal and a shiny atlas per set, 8 frames each, with the four directions', () => {
    // The follower sets' sprites (Johto's zones' own follower-mon sprites are not theirs).
    const sets = new Set((r.pack.registries.followers as unknown as FollowerSprite[]).flatMap((f) => [f.sprite, f.shiny]));
    const sprites = (r.pack.registries.sprites as unknown as BillboardSprite[]).filter((s) => sets.has(s.id));
    expect(sprites).toHaveLength(1132);
    for (const s of sprites) {
      expect(s.frameCount).toBe(8);
      expect(r.assets.has(s.atlas.slice('hgss:'.length))).toBe(true);
      for (const d of ['up', 'down', 'left', 'right']) expect(s.animations[`walk-${d}`]!.length).toBeGreaterThan(1);
    }
    expect(r.pack.manifest).toMatchObject({ id: 'hgss', name: 'HeartGold/SoulSilver assets', version: '1.1.0', addon: true, dependencies: { platinum: '*' } });
    expect(r.pack.manifest.cosmetic).toBeUndefined();
    expect(r.pack.provenance).toBe('rom-derived');
    // Sprites are named as the followers are, for mods to use: species, form, gender, shiny.
    const ids = new Set(sprites.map((s) => s.id));
    for (const id of ['DRAGONITE', 'DRAGONITE_SHINY', 'ROTOM_FORM_1', 'PIKACHU_FEMALE']) expect(ids.has(`hgss:SPRITE_FOLLOWER_${id}` as never), id).toBe(true);
    expect((r.pack.registries.followers as unknown as FollowerSprite[]).find((f) => f.id === 'hgss:FOLLOWER_DRAGONITE')).toMatchObject({ sprite: 'hgss:SPRITE_FOLLOWER_DRAGONITE', shiny: 'hgss:SPRITE_FOLLOWER_DRAGONITE_SHINY' });
  });

  it('follower talk: the 70 global rules, their interactions, motions and messages, 14 bubbles', () => {
    const [talk] = r.pack.registries.followerTalk as unknown as FollowerTalk[];
    expect(talk!.rules).toHaveLength(70);
    expect(talk!.interactions).toHaveLength(new Set(talk!.rules.map((x) => x.interaction)).size);
    expect(talk!.messages.length).toBeGreaterThan(40);
    expect(talk!.messages.every((m) => m.text.length > 0 && !/{var [5-9]}/.test(m.text))).toBe(true);
    const motions = new Set(talk!.motions.map((m) => m.id));
    for (const i of talk!.interactions) for (const s of i.steps) if (s.motion) expect(motions.has(s.motion)).toBe(true);
    expect(talk!.emotes).toHaveLength(14);
    expect(talk!.emoteFrames).toEqual([{ frame: 0, ticks: 0 }, { frame: 1, ticks: 4 }, { frame: 0, ticks: 8 }, { frame: 1, ticks: 12 }]);
    for (const e of talk!.emotes) expect(r.assets.has(`talk/emote_${e.split('_').pop()}.png`)).toBe(true);
  });

  it('the HGSS player sprites: Ethan and Lyra on foot (walk, run) and on the bicycle (walk, the six bike poses)', () => {
    const sprites = new Map((r.pack.registries.sprites as unknown as BillboardSprite[]).map((s) => [s.id as string, s]));
    for (const id of Object.values(HGSS_PLAYER_SPRITES.walk)) {
      const s = sprites.get(id)!;
      expect(s.frameCount).toBe(32);
      for (const d of ['up', 'down', 'left', 'right']) for (const k of ['stand', 'walk', 'run']) expect(s.animations[`${k}-${d}`]!.length, `${id} ${k}-${d}`).toBeGreaterThan(0);
      expect(s.animations['run-down']!.map((f) => f.ticks)).toEqual([4, 4, 4, 4]);
    }
    for (const id of Object.values(HGSS_PLAYER_SPRITES.cycle)) {
      expect(Object.keys(sprites.get(id)!.animations).filter((k) => k.startsWith('pose-bike-')).sort()).toEqual([4, 5, 6, 7, 8, 9].map((k) => `pose-bike-${k}`));
    }
  });

  it('Ethan and Lyra surfing, at the counter, saving and fishing have the poses of Platinum\'s trainer', () => {
    const sprites = new Map((r.pack.registries.sprites as unknown as BillboardSprite[]).map((s) => [s.id as string, s]));
    const dirs = ['up', 'down', 'left', 'right'];
    const poses = { surf: dirs.map((d) => `pose-surf-${d}`), heal: ['pose-give', 'pose-receive'], save: ['pose-save'], fishing: dirs.map((d) => `pose-fishing-${d}`) };
    for (const [look, names] of Object.entries(poses) as [keyof typeof poses, string[]][]) {
      for (const id of Object.values(HGSS_PLAYER_SPRITES[look])) expect(Object.keys(sprites.get(id)!.animations).filter((k) => k.startsWith('pose-')).sort(), id).toEqual([...names].sort());
    }
    // Surf looks each of the four ways.
    for (const id of Object.values(HGSS_PLAYER_SPRITES.surf)) expect(dirs.map((d) => sprites.get(id)!.animations[`stand-${d}`]![0]!.frame)).toEqual([0, 1, 2, 3]);
  });
});
