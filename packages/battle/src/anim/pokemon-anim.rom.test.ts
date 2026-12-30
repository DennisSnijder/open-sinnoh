/**
 * The Pokémon's entrance animations on the real ROMs (OPENSINNOH_NDS_ROM, HeartGold's OPENSINNOH_HGSS_ROM; skipped
 * without them): every script and every species' own front and back play to their end, back at rest, on the picture.
 */
import { describe, expect, it } from 'vitest';
import type { PokemonSpriteAnim, Registries } from '@opensinnoh/contracts';
import { loadPacks } from '@opensinnoh/core';
import { HEARTGOLD_ROM, hgssSlice } from '../../../../tests/hgss-rom.ts';
import { romSlice } from '../../../../tests/rom.ts';
import { PokemonAnimPlayer } from './pokemon-anim.ts';

/** The longest of them take some five seconds. */
const LONGEST = 200;

const games = [
  { game: 'Platinum', rom: process.env.OPENSINNOH_NDS_ROM, slice: romSlice },
  { game: 'HeartGold', rom: HEARTGOLD_ROM, slice: hgssSlice },
];
for (const { game, rom, slice } of games)
  describe.skipIf(!rom)(`${game}'s Pokémon entrances`, () => {
    it('all play to their end', () => {
      const reg = loadPacks([slice().pack], '1.0.0', () => {}).registries as unknown as Registries;
      const scripts = [...reg.battleAnimData.values()][0]!.pokemonAnims;
      expect(scripts).toHaveLength(143);
      const play = (anim: PokemonSpriteAnim, name: string, flip: boolean) => {
        const p = new PokemonAnimPlayer(anim, scripts, flip);
        let ticks = 0;
        for (; !p.done && ticks < LONGEST; ticks++) {
          p.tick();
          const v = p.view;
          if (![v.dx, v.dy, v.scaleX, v.scaleY, v.rotation, v.pivotX].every(Number.isFinite) || Math.hypot(v.dx, v.dy) > 256) throw new Error(`${name}: ${JSON.stringify(v)} at tick ${ticks}`);
        }
        expect(p.done, name).toBe(true);
        expect(p.view, name).toEqual({ frame: 0, dx: 0, dy: 0, scaleX: 1, scaleY: 1, rotation: 0, pivotX: 0, fade: null });
        return ticks;
      };
      for (let animation = 0; animation < scripts.length; animation++) for (const flip of [false, true]) play({ frames: [], animation, startDelay: 0, cryDelay: 0 }, `script ${animation}`, flip);
      expect(reg.pokemonSprites.size).toBeGreaterThan(490);
      for (const s of reg.pokemonSprites.values()) {
        play(s.front, `${s.id} front`, false);
        play(s.back, `${s.id} back`, false);
      }
    }, 60_000);
  });
