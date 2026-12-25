import { describe, expect, it } from 'vitest';
import { parseIR, printIR, type Id } from '@opensinnoh/core';
import { decodeScriptFile, resolveScriptId } from './decode.ts';
import { COMMAND_BY_NAME } from '../commands.ts';
import { HEARTGOLD_COMMANDS as HG, hgssFileLabel } from '../hgss-commands.ts';
import { classifyHeartGoldOps, implementedOps } from '../coverage.ts';
import { Driver, loadFixture, newState } from '../test-support.ts';

/** Synthetic HeartGold bytecode by op name (our own writer; no ROM bytes). */
class Asm {
  bytes: number[] = [];
  private fixups: { at: number; label: string }[] = [];
  labels = new Map<string, number>();
  label(name: string) {
    this.labels.set(name, this.bytes.length);
    return this;
  }
  u8(v: number) {
    this.bytes.push(v & 0xff);
    return this;
  }
  u16(v: number) {
    return this.u8(v).u8(v >> 8);
  }
  rel(label: string) {
    this.fixups.push({ at: this.bytes.length, label });
    return this.u16(0).u16(0);
  }
  op(name: string) {
    const c = HG.byName.get(name);
    if (!c) throw new Error(name);
    return this.u16(c.opcode);
  }
  build(): Uint8Array {
    const out = new Uint8Array(this.bytes);
    const v = new DataView(out.buffer);
    for (const f of this.fixups) v.setInt32(f.at, this.labels.get(f.label)! - (f.at + 4), true);
    return out;
  }
}

const NEW_BARK = HG.scriptFiles.indexOf('scr_seq_0842_T20');

describe("HeartGold's command table", () => {
  it('has the 853 opcodes in order', () => {
    expect(HG.commands.map((c) => c.opcode)).toEqual([...Array(853).keys()]);
  });

  it('shares Platinum ops by name, with their operands, and names the rest its own', () => {
    for (const c of HG.commands) {
      const pl = COMMAND_BY_NAME.get(c.name);
      if (c.shared) expect(pl?.operands, c.name).toEqual(c.operands);
      else expect(pl, `${c.name} is a Platinum op`).toBeUndefined();
    }
    // One name, one handler: ScrCmd_Dummy is listed at 1 and 486.
    const byName = new Map<string, number[]>();
    for (const c of HG.commands) byName.set(c.name, [...(byName.get(c.name) ?? []), c.opcode]);
    expect([...byName].filter(([, ops]) => ops.length > 1)).toEqual([['dummy', [1, 486]]]);
  });

  it('classifies shared ops as Platinum does, and HeartGold-only ops by their own handlers', () => {
    const ops = classifyHeartGoldOps();
    expect(ops.length).toBe(853);
    expect(ops.find((o) => o.op === 'message')).toMatchObject({ opcode: 45, status: 'implemented' });
    expect(ops.find((o) => o.opcode === 132)).toMatchObject({ op: 'gender_msg_box', status: 'implemented' });
    expect(ops.find((o) => o.opcode === 780)).toMatchObject({ op: 'casino_game', status: 'unimplemented' });
    // Every HeartGold-only handler is an op of HeartGold's table, never a Platinum op.
    const hgOnly = new Set(HG.commands.filter((c) => !c.shared).map((c) => c.name));
    for (const op of implementedOps()) if (!COMMAND_BY_NAME.has(op) && hgOnly.has(op)) expect(ops.find((o) => o.op === op)?.status).toBe('implemented');
  });

  it('resolves script ids by its own ranges', () => {
    expect(resolveScriptId(2033, null, HG)).toEqual({ member: HG.scriptFiles.indexOf('scr_seq_0003'), entry: 33, textBank: 40 });
    expect(resolveScriptId(0, null, HG)).toEqual({ member: 140, entry: 0, textBank: 184 });
    expect(resolveScriptId(7, NEW_BARK, HG)).toEqual({ member: NEW_BARK, entry: 6, textBank: null });
    expect(HG.scriptIds).toMatchObject({ trainerApproach: 3739, hiddenItems: 8000, hiddenItemFlags: 800, fieldMoves: { cut: 10000, headbutt: 10014, whirlpool: 10016 } });
    expect(hgssFileLabel('scr_seq_0842_T20')).toBe('scr_seq_T20');
    expect(hgssFileLabel('scr_seq_0149')).toBe('scr_seq_0149');
    expect(HG.memberKind(HG.scriptFiles.indexOf('scr_seq_0615_T20_hdr'))).toBe('init');
  });
});

describe('decodeScriptFile with the HeartGold table (synthetic)', () => {
  const a = new Asm()
    .rel('A')
    .rel('B')
    .u16(0xfd13)
    .label('A')
    .op('message').u8(3) // NPCMsg
    .op('unused_017').u8(2).rel('B') // ObjectGoTo: a branch
    .op('hg_cmd_465').u16(2).u16(0x8004).u16(5) // group connection, action 2: two var-or-values
    .op('hg_cmd_465').u16(6) // action 6: nothing more
    .op('menu_init').u8(1).u8(2).u8(0).u8(1).u16(0x800c) // its own bank appended
    .op('end')
    .label('B')
    .op('call_common_script').u16(2033)
    .op('unused_013').u16(9700) // RunScript: a script id too
    .op('apply_movement').u16(253).rel('MV')
    .op('end')
    .label('MV')
    .u16(103).u16(1) // emote_question_mark
    .u16(100).u16(1) // pokecenter_nurse_bow
    .u16(0xfe).u16(0);
  const d = decodeScriptFile(a.build(), { member: NEW_BARK, textBank: 542, isMapFile: true, table: HG });

  it('decodes to the shared names, HeartGold-only names and heartgold ids', () => {
    expect(printIR(d.ir)).toBe(
      [
        'heartgold:scr_seq_T20_000::',
        '  message text(heartgold:text/542/3)',
        '  unused_017 2, label(heartgold:scr_seq_T20_001)',
        '  hg_cmd_465 2, var(heartgold:var/32772), 5',
        '  hg_cmd_465 6',
        '  menu_init 1, 2, 0, 1, var(heartgold:var/32780), 542',
        '  end',
        '',
        'heartgold:scr_seq_T20_001::',
        '  call_common_script label(heartgold:scr_seq_0003_033)',
        '  unused_013 label(heartgold:scr_seq_0163_000)',
        '  apply_movement 253, movement(heartgold:scr_seq_T20/mv_3c)',
        '  end',
        '',
      ].join('\n'),
    );
    expect(d.movements).toEqual([{ id: 'heartgold:scr_seq_T20/mv_3c', steps: [{ op: 'emote_question_mark', count: 1 }, { op: 'pokecenter_nurse_bow', count: 1 }] }]);
    expect(parseIR(printIR(d.ir))).toEqual(d.ir);
  });

  it('fails on a command that starts inside another (a desynced layout)', () => {
    // The branch lands on wait_time's first operand, whose bytes (02 00) read as `end`.
    const b = new Asm().rel('A').u16(0xfd13).label('A').op('go_to_if').u8(1).rel('X').op('wait_time').label('X').u16(2).u16(0x8000).op('end');
    expect(() => decodeScriptFile(b.build(), { member: NEW_BARK, textBank: 542, isMapFile: true, table: HG })).toThrow(/starts inside the command before it/);
  });
});

describe('the runner on HeartGold-only ops', () => {
  it('logs and counts each, and goes on (a no-op until it has a handler)', () => {
    const fixture = loadFixture();
    const ir = parseIR(['test:Hg::', '  hg_cmd_600', '  follow_mon_face_player', '  hg_cmd_600', '  end', ''].join('\n'));
    const labels = new Map([...fixture.labels, ...Object.entries(ir.labels).map(([id, commands]) => [id as Id, { pack: 'test', commands }] as const)]);
    const d = new Driver(fixture.registries, labels, newState());
    d.vm.start({ label: 'test:Hg' as Id, zone: 'fixture:TOWN' as Id, source: 'test' });
    d.until(() => !d.vm.running(), 10);
    expect(Object.fromEntries(d.log.keys)).toEqual({ 'cmd:hg_cmd_600': 2, 'cmd:follow_mon_face_player': 1 });
  });
});
