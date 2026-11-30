/**
 * Hashes the importers' output (pack JSON and every asset) for a before/after check of an importer change:
 *
 *   pnpm tsx tools/hash-imports.ts platinum|heartgold|hgss <rom.nds> [slice]
 *
 * Prints one SHA-1 over the pack and the sorted assets, and per registry.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { importHeartGold, importPlatinum } from '../packages/importer/src/index.ts';
import { runAddonImporter } from '../packages/app/src/importer.ts';

const [which, romPath, slice] = process.argv.slice(2);
if (!which || !romPath) {
  console.error('usage: tsx tools/hash-imports.ts platinum|heartgold|hgss <rom.nds> [slice]');
  process.exit(2);
}
const rom = new Uint8Array(readFileSync(romPath));
const t0 = Date.now();
const { pack, assets } =
  which === 'platinum' ? await importPlatinum(rom, () => {}, { slice: slice === 'slice' }) : which === 'heartgold' ? await importHeartGold(rom, () => {}, { slice: slice === 'slice' }) : await runAddonImporter(rom as unknown as Parameters<typeof runAddonImporter>[0], () => {});
const ms = Date.now() - t0;
const h = createHash('sha1');
const json = JSON.stringify(pack);
h.update(json);
let assetBytes = 0;
for (const [p, b] of [...assets].sort(([a], [b]) => (a < b ? -1 : 1))) {
  h.update(p).update(b);
  assetBytes += b.length;
}
console.log(`${which}${slice ? ' slice' : ''}: ${h.digest('hex')} (${ms} ms, pack JSON ${(json.length / 1e6).toFixed(2)} MB, ${assets.size} assets ${(assetBytes / 1e6).toFixed(2)} MB)`);
for (const [k, v] of Object.entries(pack.registries)) console.log(`  ${k} ${createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 12)} ${(JSON.stringify(v).length / 1e6).toFixed(2)} MB`);
console.log(`  scripts ${createHash('sha1').update(JSON.stringify(pack.scripts)).digest('hex').slice(0, 12)} ${(JSON.stringify(pack.scripts).length / 1e6).toFixed(2)} MB`);
