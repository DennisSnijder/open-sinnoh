/**
 * Vitest global setup: no importer module graph unless this run uses a ROM (Platinum's, HeartGold's or both). Their paths
 * are not in the `import` itself: Vitest follows those, and `pnpm test:changed` would run every test for an edit in any
 * package the importer uses.
 */
const ROMS = [
  { variable: 'OPENSINNOH_NDS_ROM', game: 'Platinum', module: './rom.ts', prepare: 'prepareRomCache' },
  { variable: 'OPENSINNOH_HGSS_ROM', game: 'HeartGold and Johto', module: './hgss-rom.ts', prepare: 'prepareHgssCache' },
];

export default async function setup(): Promise<void> {
  const skipped = ROMS.filter((r) => !process.env[r.variable]);
  if (skipped.length) console.log(`Skipped without a ROM: ${skipped.map((r) => `the ${r.game} tests (${r.variable})`).join(', ')}`);
  for (const { variable, module, prepare } of ROMS) if (process.env[variable]) await ((await import(module)) as Record<string, () => Promise<void>>)[prepare]!();
}
