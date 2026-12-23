import type { Id, PackData } from '@opensinnoh/core';
import type { Zone } from '@opensinnoh/contracts';

/** A system test's constructed start at the native continuation (not a new CP15 trigger in the game). */
export function m5cSystemPack(pack: PackData): PackData {
  const zones = (pack.registries.zones as unknown as Zone[]).map((z) => {
    if (z.id !== 'platinum:MAP_HEADER_SPEAR_PILLAR') return z;
    const row = { var: 'platinum:VAR_SPEAR_PILLAR_STATE' as Id, value: 2, label: 'platinum:SpearPillar_Cyrus' as Id };
    return { ...z, mapScripts: { ...z.mapScripts, onFrame: [...z.mapScripts.onFrame, row] } };
  });
  return { ...pack, registries: { ...pack.registries, zones: zones as unknown as PackData['registries'][string] } };
}

