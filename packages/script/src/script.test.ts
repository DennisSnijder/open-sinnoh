import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIR, printIR } from '@opensinnoh/core';
import quest from '../examples/quest.ts';
import { generateOps, OPS_FILE } from '../tools/gen-ops.ts';
import { compile, encounter, eq, flag, ge, item, label, map, movement, ne, not, species, test, text, trainer, variable, type Body, type Script } from './index.ts';

const ir = (...defs: Parameters<typeof compile>[0]) => printIR(compile(defs));
/** One label's IR body (indented lines after the header). */
const body = (b: Body) => ir(label('x:L', b));
const lines = (...l: string[]) => l.map((s) => (s.endsWith('::') || s === '' ? s : `  ${s}`)).join('\n') + '\n';

const F = flag('x:FLAG_A');
const V = variable('x:VAR_A');
const W = variable('x:VAR_B');
const T1 = text('x:Text_1');
const T2 = text('x:Text_2');

describe('script builder', () => {
  it('prints one IR command per op method, with each operand kind', () => {
    expect(
      body((s) => {
        s.lockAll();
        s.message(T1);
        s.setFlag(F);
        s.setVarFromValue(V, 7);
        s.addVar(V, W);
        s.applyMovement(255, movement('x:MV_WALK'));
        s.givePokemon(species('x:SPECIES_A'), 5, item('x:ITEM_B'), V);
        s.call(label('x:Other'));
        s.goToIf('ne', label('x:Other'));
        s.doStrengthFunc(1, V, 2);
        s.end();
      }),
    ).toBe(
      lines(
        'x:L::',
        'lock_all',
        'message text(x:Text_1)',
        'set_flag flag(x:FLAG_A)',
        'set_var_from_value var(x:VAR_A), 7',
        'add_var var(x:VAR_A), var(x:VAR_B)',
        'apply_movement 255, movement(x:MV_WALK)',
        'give_pokemon species(x:SPECIES_A), 5, item(x:ITEM_B), var(x:VAR_A)',
        'call label(x:Other)',
        'go_to_if "ne", label(x:Other)',
        'do_strength_func 1, var(x:VAR_A), 2',
        'end',
      ),
    );
  });

  it('if: the branch goes into a generated label; open ends meet in another', () => {
    expect(
      body((s) => {
        s.if(F, (s) => s.message(T1), (s) => s.message(T2));
        s.end();
      }),
    ).toBe(
      lines(
        'x:L::',
        'check_flag flag(x:FLAG_A)',
        'go_to_if "eq", label(x:L/1)',
        'message text(x:Text_2)',
        'go_to label(x:L/2)',
        '',
        'x:L/1::',
        'message text(x:Text_1)',
        'go_to label(x:L/2)',
        '',
        'x:L/2::',
        'end',
      ),
    );
  });

  it('if: a branch that ends needs no meeting label', () => {
    expect(
      body((s) => {
        s.if(not(F), (s) => s.end());
        s.message(T1);
        s.end();
      }),
    ).toBe(lines('x:L::', 'check_flag flag(x:FLAG_A)', 'go_to_if "ne", label(x:L/1)', 'message text(x:Text_1)', 'end', '', 'x:L/1::', 'end'));
  });

  it('compares a var to a value or a var, and branches on any check with test()', () => {
    expect(
      body((s) => {
        s.if(eq(V, 1), (s) => s.end());
        s.if(ge(V, W), (s) => s.end());
        s.if(not(ne(V, 2)), (s) => s.end());
        s.if(test((s) => s.checkTrainerFlag(V), 'eq'), (s) => s.end());
        s.end();
      }),
    ).toBe(
      lines(
        'x:L::',
        'compare_var_to_value var(x:VAR_A), 1',
        'go_to_if "eq", label(x:L/1)',
        'compare_var_to_var var(x:VAR_A), var(x:VAR_B)',
        'go_to_if "ge", label(x:L/2)',
        'compare_var_to_value var(x:VAR_A), 2',
        'go_to_if "eq", label(x:L/3)',
        'check_trainer_flag var(x:VAR_A)',
        'go_to_if "eq", label(x:L/4)',
        'end',
        '',
        'x:L/1::',
        'end',
        '',
        'x:L/2::',
        'end',
        '',
        'x:L/3::',
        'end',
        '',
        'x:L/4::',
        'end',
      ),
    );
  });

  it('switch: one compare and label per case, the default inline', () => {
    expect(
      body((s) => {
        s.switch(V, { 2: (s) => s.message(T2), 1: (s) => s.message(T1) }, (s) => s.end());
        s.closeMessage();
        s.end();
      }),
    ).toBe(
      lines(
        'x:L::',
        'compare_var_to_value var(x:VAR_A), 1',
        'go_to_if "eq", label(x:L/1)',
        'compare_var_to_value var(x:VAR_A), 2',
        'go_to_if "eq", label(x:L/2)',
        'end',
        '',
        'x:L/1::',
        'message text(x:Text_1)',
        'go_to label(x:L/3)',
        '',
        'x:L/2::',
        'message text(x:Text_2)',
        'go_to label(x:L/3)',
        '',
        'x:L/3::',
        'close_message',
        'end',
      ),
    );
  });

  it('nested branches meet once, at the next command', () => {
    const out = body((s) => {
      s.if(F, (s) => s.message(T1), (s) => s.if(eq(V, 0), (s) => s.message(T2)));
      s.end();
    });
    expect(out).toBe(
      lines(
        'x:L::',
        'check_flag flag(x:FLAG_A)',
        'go_to_if "eq", label(x:L/1)',
        'compare_var_to_value var(x:VAR_A), 0',
        'go_to_if "eq", label(x:L/2)',
        'go_to label(x:L/3)',
        '',
        'x:L/1::',
        'message text(x:Text_1)',
        'go_to label(x:L/3)',
        '',
        'x:L/2::',
        'message text(x:Text_2)',
        'go_to label(x:L/3)',
        '',
        'x:L/3::',
        'end',
      ),
    );
  });

  it('prints IR that parses back to the same labels', () => {
    const ir = compile(quest);
    expect(parseIR(printIR(ir))).toEqual(ir);
  });

  it('fails loudly on mistakes the types catch, for scripts run without a type check', () => {
    const bad = (b: (s: Script) => void) => () => label('x:L', b);
    // @ts-expect-error a flag where a text goes
    expect(bad((s) => s.message(F))).toThrow('x:L: message operand 1: expected text(...), got flag(x:FLAG_A)');
    // @ts-expect-error too few operands
    expect(bad((s) => s.setVarFromValue(V))).toThrow('x:L: set_var_from_value takes 2 operands, got 1');
    expect(bad((s) => s.setVarFromValue(V, 70000))).toThrow('expected an integer 0–65535, got 70000');
    // @ts-expect-error not a condition
    expect(bad((s) => s.goToIf('equal', label('x:M')))).toThrow('expected a condition (lt, eq, gt, le, ge, ne), got "equal"');
    // @ts-expect-error no such op
    expect(bad((s) => s.lockAl())).toThrow('s.lockAl is not a function');
    expect(() => text('Text_1' as 'x:y')).toThrow('text("Text_1"): expected an id like "my-mod:NAME"');
  });

  it('a record ref goes only where the VM resolves one, of its kind (vm REF_OPERANDS)', () => {
    const bad = (b: (s: Script) => void) => () => label('x:L', b);
    expect(body((s) => (s.warp(map('x:ZONE'), 0, V, 2, 0), s.playCry(species('x:SPECIES_A'), 0), s.playTrainerEncounterBgm(trainer('x:TRAINER_A')), s.end()))).toBe(
      lines('x:L::', 'warp map(x:ZONE), 0, var(x:VAR_A), 2, 0', 'play_cry species(x:SPECIES_A), 0', 'play_trainer_encounter_bgm trainer(x:TRAINER_A)', 'end'),
    );
    // @ts-expect-error a species where a zone goes
    expect(bad((s) => s.warp(species('x:SPECIES_A'), 0, 1, 1, 0))).toThrow('x:L: warp operand 1: expected var(...) or map(...), got species(x:SPECIES_A)');
    // @ts-expect-error an operand that names no record
    expect(bad((s) => s.warp(map('x:ZONE'), 0, item('x:ITEM_A'), 1, 0))).toThrow('warp operand 3: expected var(...), got item(x:ITEM_A)');
    // A record's number for the common scripts: any record kind, nothing else.
    expect(body((s) => (s.opensinnohSetVarFromRecord(V, item('x:ITEM_A')), s.end()))).toBe(lines('x:L::', 'opensinnoh_set_var_from_record var(x:VAR_A), item(x:ITEM_A)', 'end'));
    // @ts-expect-error a var is no record
    expect(bad((s) => s.opensinnohSetVarFromRecord(V, W))).toThrow('expected map(...) or species(...) or item(...) or trainer(...), got var(x:VAR_B)');
  });

  it('fails loudly on a label that runs past its end, unreachable commands and duplicate labels', () => {
    expect(() => label('x:L', (s) => s.lockAll())).toThrow('x:L runs past its last command: end it with s.end(), s.goTo(...) or s.return()');
    expect(() => label('x:L', (s) => (s.end(), s.lockAll()))).toThrow('x:L: lock_all is unreachable');
    const bothEnd: Body = (s) => {
      s.if(F, (s) => s.end(), (s) => s.end());
      s.end();
    };
    expect(() => label('x:L', bothEnd)).toThrow('x:L: end is unreachable');
    const a = label('x:L', (s) => s.end());
    expect(() => compile([a, a])).toThrow('label x:L is defined twice');
  });

  it('the README example is examples/quest.ts, and compiles to this IR', () => {
    const readme = readFileSync(join(import.meta.dirname, '../README.md'), 'utf8');
    expect(readme).toContain(readFileSync(join(import.meta.dirname, '../examples/quest.ts'), 'utf8'));
    expect(ir(...quest)).toBe(
      lines(
        'fixture:Quest_Healer::',
        'lock_all',
        'face_player',
        'check_flag flag(fixture:FLAG_TALKED_TO_HELPER)',
        'go_to_if "eq", label(fixture:Quest_Healer/1)',
        'message text(fixture:Text_HealerAsk)',
        'show_yes_no_menu var(fixture:VAR_RESULT)',
        'compare_var_to_value var(fixture:VAR_RESULT), 0',
        'go_to_if "eq", label(fixture:Quest_Healer/2)',
        'message text(fixture:Text_HealerBye)',
        'wait_button',
        'go_to label(fixture:Quest_Healer/3)',
        '',
        'fixture:Quest_Healer/1::',
        'message text(fixture:Text_HelperAgain)',
        'wait_button',
        'go_to label(fixture:Quest_Healer/3)',
        '',
        'fixture:Quest_Healer/2::',
        'set_flag flag(fixture:FLAG_TALKED_TO_HELPER)',
        'heal_party',
        'message text(fixture:Text_HealerDone)',
        'wait_button',
        'go_to label(fixture:Quest_Healer/3)',
        '',
        'fixture:Quest_Healer/3::',
        'close_message',
        'release_all',
        'end',
      ),
    );
  });

  it('the engine-owned ops: opensinnoh_static_battle takes an encounter ref and nothing else', () => {
    expect(body((s) => (s.opensinnohStaticBattle(encounter('x:DRAGON')), s.end()))).toBe(lines('x:L::', 'opensinnoh_static_battle encounter(x:DRAGON)', 'end'));
    expect(() => body((s) => s.opensinnohStaticBattle(species('x:SPECIES_A') as never))).toThrow(/expected encounter\(\.\.\.\), got species\(x:SPECIES_A\)/);
  });

  it('ops.ts is generated from the current op table', () => {
    expect(readFileSync(OPS_FILE, 'utf8')).toBe(generateOps());
  });
});
