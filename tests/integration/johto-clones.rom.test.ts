/**
 * The `hgss` add-on's people seen from both sides of a border, its map pictures and tables, and Ethan's and Lyra's
 * pictures. HeartGold has ten clones in seven zones; four are on Kanto's borders, which the add-on leaves out.
 */
import { describe, expect, it } from 'vitest';
import type { GameTables, Ui2dSheet, Zone } from '@opensinnoh/contracts';
import { johtoSlice, JOHTO_ROMS } from '../johto-rom.ts';

describe.skipIf(!JOHTO_ROMS)('the HGSS add-on (OPENSINNOH_HGSS_ROM)', () => {
  const list = <T>(name: string) => (johtoSlice().registries as Record<string, unknown>)[name] as T[];

  it('a clone stands where the object it copies does, with no flag or script of its own', () => {
    const zones = new Map(list<Zone>('zones').map((z) => [z.id, z]));
    const clones = [...zones.values()].flatMap((z) => z.events.objects.filter((o) => o.cloneOf).map((o) => [z.id, o] as const));
    const per = clones.reduce<Record<string, number>>((n, [zone]) => ({ ...n, [zone]: (n[zone] ?? 0) + 1 }), {});
    expect(per).toEqual({ 'hgss:MAP_ROUTE_44': 1, 'hgss:MAP_OLIVINE': 1, 'hgss:MAP_ROUTE_48': 4 });
    for (const [zone, o] of clones) {
      expect([o.hideFlag, o.label], zone).toEqual([undefined, undefined]);
      const real = zones.get(o.cloneOf!)!.events.objects.find((r) => r.localId === o.localId)!;
      expect([real.sprite, real.x, real.z], zone).toEqual([o.sprite, o.x, o.z]);
    }
  });

  it("the map: its pictures, and places and landings of the zones that are there", () => {
    const map = list<GameTables>('gameTables')[0]!.regionMap!;
    const sheets = new Map(list<Ui2dSheet>('ui2d').map((s) => [s.id, s]));
    for (const id of [map.map, map.plans, map.frame, map.panel, map.marks]) expect(sheets.has(id), id).toBe(true);
    const zones = new Set(list<Zone>('zones').map((z) => z.id));
    const texts = new Set(list<{ id: string }>('texts').map((t) => t.id));
    expect([map.places.length, map.flyPoints.length]).toEqual([56, 17]);
    for (const p of map.places) expect([zones.has(p.zone), texts.has(p.text)], p.zone).toEqual([true, true]);
  });

  it("Ethan's and Lyra's pictures have the cells of Lucas's and Dawn's", () => {
    const sheets = new Map(list<Ui2dSheet>('ui2d').map((s) => [s.id as string, s]));
    for (const gender of ['male', 'female']) {
      expect(sheets.get(`hgss:ui2d/field_cutin/player_${gender}`)!.cells.map((c) => [c.w, c.h])).toEqual(Array.from({ length: 10 }, () => [32, 32]));
      expect(sheets.get(`hgss:ui2d/cut_in/player_${gender}`)!.cells.map((c) => [c.w, c.h])).toEqual([[96, 64]]);
    }
  });
});
