/** Vitest global setup: no importer module graph unless this run uses a ROM (Platinum's, HeartGold's or both). */
export default async function setup(): Promise<void> {
  if (process.env.OPENSINNOH_NDS_ROM) {
    const { prepareRomCache } = await import('./rom.ts');
    await prepareRomCache();
  }
  if (process.env.OPENSINNOH_HGSS_ROM) {
    const { prepareHgssCache } = await import('./hgss-rom.ts');
    await prepareHgssCache();
  }
}
