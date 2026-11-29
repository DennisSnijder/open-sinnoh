import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIR, type Id } from '@opensinnoh/core';
import { roundTrip } from '../test/round-trip.ts';
import { ejectLabel } from './index.ts';

const PACKS = join(import.meta.dirname, '../../../packs');
const packIR = (pack: string) => parseIR(readFileSync(join(PACKS, pack, 'scripts.ir'), 'utf8'), `${pack}/scripts.ir`);

describe('eject', () => {
  it.each(['fixture', 'demo-mod', 'fogbound-valley'])('ejects every %s label to TypeScript that compiles to the same IR', (pack) => {
    const ir = packIR(pack);
    const { compiled, different, refused } = roundTrip(ir);
    expect(refused).toEqual(new Map());
    expect(different).toEqual([]);
    expect([...compiled].sort()).toEqual(Object.keys(ir.labels).sort());
  });

  it('prints a label and the inner blocks it branches to, other labels as references', () => {
    const ir = parseIR(`x:Quest::
  lock_all
  check_flag flag(x:FLAG_DONE)
  go_to_if "eq", label(x:Quest/1)
  message text(x:Text_Ask)
  call label(x:Shared)
  warp map(x:ZONE), 0, 16, 20, 0
  end

x:Quest/1::
  set_var_from_value var(x:VAR_STATE), 2
  go_to label(x:Elsewhere)

x:Other/1::
  end
`);
    expect(ejectLabel(ir.labels, 'x:Quest' as Id, '// header\n')).toBe(`// header
import { flag, label, map, text, variable } from '@opensinnoh/script';

export default [
  label('x:Quest', (s) => {
    s.lockAll();
    s.checkFlag(flag('x:FLAG_DONE'));
    s.goToIf('eq', label('x:Quest/1'));
    s.message(text('x:Text_Ask'));
    s.call(label('x:Shared'));
    s.warp(map('x:ZONE'), 0, 16, 20, 0);
    s.end();
  }),
  label('x:Quest/1', (s) => {
    s.setVarFromValue(variable('x:VAR_STATE'), 2);
    s.goTo(label('x:Elsewhere'));
  }),
];
`);
  });

  it('refuses what the builder cannot write, with the reason', () => {
    const ir = parseIR(`x:Scene::
  fr_go_to label(x:Scene)

x:Tower::
  call_battle_tower_function 5, 0, 0
  end

x:Open::
  lock_all

x:Mystery::
  not_an_op
  end
`);
    expect(() => ejectLabel(ir.labels, 'x:Scene' as Id)).toThrow('x:Scene is a frontier scene (fr_go_to)');
    expect(() => ejectLabel(ir.labels, 'x:Tower' as Id)).toThrow('x:Tower: call_battle_tower_function operand 3: expected var(...), got 0');
    expect(() => ejectLabel(ir.labels, 'x:Open' as Id)).toThrow('x:Open runs past its last command');
    expect(() => ejectLabel(ir.labels, 'x:Mystery' as Id)).toThrow('x:Mystery: not_an_op is not an op the builder knows');
    expect(() => ejectLabel(ir.labels, 'x:Nope' as Id)).toThrow('no label x:Nope');
  });
});
