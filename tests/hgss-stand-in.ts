/**
 * The HGSS asset pack stood in for (no HeartGold ROM): its manifest (importer `HGSS_MANIFEST`) with no records, so a
 * mod that depends on it (packs/fogbound-valley) loads in tests without OPENSINNOH_HGSS_ROM. What the mod names of it
 * resolves only with the real import: a species sprite (`SpeciesSprite`) draws its fallback here.
 */
import type { PackData } from '@opensinnoh/core';
import { HGSS_MANIFEST } from '@opensinnoh/importer';

export const HGSS_STAND_IN: PackData = {
  manifest: { ...HGSS_MANIFEST, dependencies: { ...HGSS_MANIFEST.dependencies }, loadAfter: [] },
  registries: {},
  scripts: { labels: {} },
  patches: [],
  remove: [],
  provenance: 'original',
};
