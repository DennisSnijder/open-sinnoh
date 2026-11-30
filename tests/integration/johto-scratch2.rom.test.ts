import { describe, it } from 'vitest';
import { bySource, nsOf, type Id } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { JOHTO_ROMS, johtoSlice } from '../johto-rom.ts';
import { romSlice } from '../rom.ts';

describe.skipIf(!JOHTO_ROMS)('j1 dump', () => {
  it('dumps', () => {
    const { registries } = loadGamePacks([romSlice().pack, johtoSlice()]);
    for (const z of (process.env.J1_ZONES ?? 'hgss:MAP_ROUTE_30').split(',')) {
      const zone = registries.zones.get(z as Id)!;
      console.log(z, JSON.stringify({ music: zone.music, enc: zone.encounters, bg: zone.battleBackground, blackOut: zone.blackOut, scripts: zone.mapScripts, matrix: zone.matrix }));
      for (const o of zone.events.objects) console.log('obj', o.localId, JSON.stringify(o.sprite), o.label, o.trainer?.id, o.hideFlag, o.x, o.z, o.y, o.facing, o.movementType, o.trainerType);
      for (const w of zone.events.warps) console.log('warp', w.x, w.z, w.toZone, w.toWarp);
      for (const c of zone.events.coords) console.log('coord', c.x, c.z, c.width, c.length, c.var, c.value, c.label);
      for (const b of zone.events.bgs) console.log('bg', b.x, b.z, b.kind, b.label);
      if (zone.encounters && process.env.J1_ENC) { const e = registries.encounters.get(zone.encounters)!; console.log('land', e.land.map((s) => `${s.species.slice(16)}:${s.minLevel}`).join(' ')); console.log('variants', JSON.stringify(e.variants)); }
    }
    for (const t of (process.env.J1_TRAINERS ?? '').split(',').filter(Boolean)) console.log(JSON.stringify(registries.trainers.get(t as Id)));
    const grid = process.env.J1_GRID; // zone,x0,z0,x1,z1
    if (grid) {
      const [z, ...n] = grid.split(',');
      const [x0, z0, x1, z1] = n.map(Number) as [number, number, number, number];
      const zone = registries.zones.get(z as Id)!;
      const matrix = registries.matrices.get(zone.matrix)!;
      for (let tz = z0; tz <= z1; tz++) {
        let line = `${String(tz).padStart(4)} `;
        for (let tx = x0; tx <= x1; tx++) {
          const cell = Math.floor(tx / 32) + Math.floor(tz / 32) * matrix.width;
          const chunk = registries.chunks.get(matrix.chunks[cell]!);
          const cz = matrix.zones?.[cell];
          if (!chunk) {
            line += ' ####';
            continue;
          }
          const t = chunk.tiles[(tx % 32) + (tz % 32) * 32]!;
          const beh = bySource(registries.tileBehaviors, t & 0xff, nsOf(chunk.id));
          const name = beh?.name ?? String(t & 0xff);
          if (process.env.J1_COMPACT) {
            const c = cz && cz !== z ? '*' : t & 0x8000 ? '#' : /GRASS/.test(name) ? 'g' : /WATER/.test(name) ? 'w' : /JUMP/.test(name) ? 'J' : /DOOR|WARP/.test(name) ? 'D' : '.';
            line += c;
          } else line += ` ${t & 0x8000 ? '█' : ' '}${name.slice(0, 4).padEnd(4).slice(0, 3)}${cz && cz !== z ? '*' : ''}`;
        }
        console.log(line);
      }
      if (!process.env.J1_COMPACT) console.log('     ' + Array.from({ length: x1 - x0 + 1 }, (_, i) => String(x0 + i).padStart(5)).join(''));
    }
  });
});
