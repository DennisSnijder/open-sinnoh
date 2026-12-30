/** The Korean particles behind names (contracts `particle`), against the routine in the Korean ROM that chooses them (OPENSINNOH_NDS_ROM). */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PARTICLE, particle } from '@opensinnoh/contracts';
import { charTable, type CharmapFile } from '@opensinnoh/importer';
import charmap from '../../packages/importer/data/charmap.json' with { type: 'json' };
import { NitroFs } from '@opensinnoh/nds';
import { NdsCpu } from '../nds-cpu.ts';
import { ROM, romBuildId } from '../rom.ts';

it.skipIf(!ROM || romBuildId() !== 'platinum-ko-rev0')('chooses the particle the ROM chooses, behind every letter', () => {
  const fs = new NitroFs(new Uint8Array(readFileSync(ROM!)));
  const cpu = new NdsCpu(fs);
  // Its constants stand behind it: the first syllable's code, two tables of a bit a syllable, the digit 0's code, the particles.
  let at = fs.header.arm9RamAddress;
  while (cpu.u32(at) !== 0x401 || cpu.u32(at + 12) !== 0x121) at += 4;
  while (cpu.u16(at) !== 0xb538) at -= 2; // push {r3, r4, r5, lr}
  const chars = charTable(charmap as unknown as CharmapFile);
  let compared = 0;
  for (const [code, char] of chars) {
    for (const kind of Object.values(PARTICLE)) {
      const answer = cpu.call(at | 1, code, kind);
      if ((answer ? chars.get(answer) : '') !== particle(char, kind)) throw new Error(`${char} (${code.toString(16)}) with ${kind}: the ROM says ${chars.get(answer)}`);
      compared++;
    }
  }
  expect(compared).toBeGreaterThan(2350 * 7);
});
