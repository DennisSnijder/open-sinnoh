/**
 * HeartGold's scripts on the real ROM (OPENSINNOH_HGSS_ROM; docs/research/heartgold-1.md, H2's VM half): every scr_seq
 * member decodes with HeartGold's command table, the base pack carries the result, and coverage runs on it.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseIR, printIR } from '@opensinnoh/core';
import { NitroFs, readNarc } from '@opensinnoh/nds';
import { decodeInitScripts, decodeScripts, HEARTGOLD_COMMANDS as HG } from '@opensinnoh/vm';
import { coverageOf, coverageSummary } from '../../packages/cli/src/coverage.ts';
import { HEARTGOLD_ROM, hgssSlice } from '../hgss-rom.ts';

describe.skipIf(!HEARTGOLD_ROM)('HeartGold scripts (OPENSINNOH_HGSS_ROM)', () => {
  it('decodes all 965 script files with no unknown op, every file ending cleanly, and every level-script table', () => {
    const fs = new NitroFs(new Uint8Array(readFileSync(HEARTGOLD_ROM!)));
    const members = readNarc(fs.file('/a/0/1/2'));
    expect(members.length).toBe(965);
    // decodeScripts throws on an unknown opcode or movement action, a read past a file's end, a branch outside it or
    // into another command's bytes: a file that decodes ends cleanly on every path.
    const r = decodeScripts({ members, mapTextBanks: new Map(), table: HG });
    expect(r.files).toBe(497);
    expect(r.opcodes.size).toBe(691);
    expect([...r.opcodes.keys()].every((op) => HG.commands[op] !== undefined)).toBe(true);
    expect(parseIR(printIR(r.ir))).toEqual(r.ir);
    // The level-script tables (`_hdr` members) resolve against their map's file (the same stem without `_hdr`).
    const inits = HG.scriptFiles.flatMap((_, m) => (HG.memberKind(m) === 'init' ? [m] : []));
    expect(inits.length).toBe(468);
    let rows = 0;
    for (const m of inits) {
      const stem = HG.scriptFiles[m]!.replace(/^scr_seq_\d{4}_/, '').replace(/_hdr$/, '');
      const map = HG.scriptFiles.findIndex((g) => g.replace(/^scr_seq_\d{4}_?/, '') === stem);
      expect(map, HG.scriptFiles[m]).toBeGreaterThanOrEqual(0);
      const init = decodeInitScripts(members[m]!, map, {}, HG);
      rows += init.onFrame.length;
    }
    expect(rows).toBeGreaterThan(0);
    console.log(`HeartGold: ${r.files} script files, ${Object.keys(r.ir.labels).length} labels, ${r.instructions} instructions, ${r.opcodes.size} distinct opcodes, ${r.movements.length} movements; ${inits.length} level-script tables (${rows} frame rows)`);
  });

  it('puts the scripts in the base pack, and coverage lists every reached op by kind', () => {
    const { pack, report } = hgssSlice();
    expect(report.counts).toMatchObject({ labels: Object.keys(pack.scripts.labels).length });
    expect(Object.keys(pack.scripts.labels)).toContain('heartgold:scr_seq_T20_000');
    const r = coverageOf([pack], 'heartgold', null);
    expect(r.base).toBe('heartgold');
    expect(r.ops.distinct).toBe(691);
    expect(r.ops.distinct).toBe(r.ops.real + r.ops.stub + r.ops.unknown);
    // Every reached op is in HeartGold's table: shared with Platinum, or HeartGold-only (no handler yet, unknown).
    expect(r.byOp.every((o) => HG.byName.has(o.op))).toBe(true);
    expect(r.heartgold!.shared.distinct + r.heartgold!.only.distinct).toBe(691);
    expect(r.byOp.filter((o) => !HG.byName.get(o.op)!.shared).every((o) => o.kind === 'unknown')).toBe(true);
    expect(r.m5).toEqual([]);
    console.log(coverageSummary(r));
  });
});
