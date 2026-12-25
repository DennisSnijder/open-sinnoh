import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIR } from '@opensinnoh/core';
import { scriptProblems } from './check-scripts.ts';

const problems = (body: string) => scriptProblems(parseIR(`my-mod:A::\n${body}`).labels).map((p) => `${p.severity} ${p.location}: ${p.message}`);

describe('what is wrong with a script before it runs', () => {
  it('an unknown command, operands it does not take, a label that does not end', () => {
    expect(problems('  lock_all\n  mesage text(my-mod:T)\n  end\n')).toEqual(['error label my-mod:A #1 mesage: there is no script command mesage']);
    expect(problems('  message\n  end\n')).toEqual(['error label my-mod:A #0 message: takes 1 operands (messageID), not 0']);
    expect(problems('  message flag(my-mod:F)\n  end\n')).toEqual(['error label my-mod:A #0 message: operand 1 (messageID) must be text(...), not flag(my-mod:F)']);
    expect(problems('  set_flag 3\n  end\n')[0]).toMatch(/^error label my-mod:A #0 set_flag: operand 1 \(\w+\) must be flag\(\.\.\.\), not 3$/);
    expect(problems('  lock_all\n')).toEqual(['error label my-mod:A: runs past its last command: end it with end, go_to or return']);
  });

  it("the original packs' scripts have none", () => {
    for (const pack of ['fixture', 'demo', 'demo-mod', 'platinum-demo', 'aurora-isle', 'fogbound-valley', 'johto']) {
      expect(scriptProblems(parseIR(readFileSync(join(import.meta.dirname, '../../../packs', pack, 'scripts.ir'), 'utf8')).labels), pack).toEqual([]);
    }
  });
});
