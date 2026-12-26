# @opensinnoh/script

Write a pack's scripts in TypeScript. They compile to the same script IR as `scripts.ir`, at build time:
the VM only ever runs the IR, so a TypeScript script cannot change the tick, the random streams or replays.

Put modules in your pack's `scripts/` folder (each `scripts/*.ts` default-exports its labels; shared helpers
go in a subfolder) and run `pnpm opensinnoh build <pack>`, which writes `scripts.ir`. `opensinnoh dev` builds it
when it starts and again when a script changes.

## An example

A healer who asks once, remembers the answer in a flag and greets you differently afterwards (fixture ids;
the same file is `examples/quest.ts`):

```ts
import { eq, flag, label, text, variable, type Script, type Text } from '@opensinnoh/script';

const TALKED = flag('fixture:FLAG_TALKED_TO_HELPER');
const RESULT = variable('fixture:VAR_RESULT');
const YES = 0; // show_yes_no_menu writes 0 for YES

// A helper is a plain function: say a line and wait for a button.
const say = (s: Script, line: Text) => {
  s.message(line);
  s.waitButton();
};

export default [
  label('fixture:Quest_Healer', (s) => {
    s.lockAll();
    s.facePlayer();
    s.if(TALKED, (s) => say(s, text('fixture:Text_HelperAgain')), (s) => {
      s.message(text('fixture:Text_HealerAsk'));
      s.showYesNoMenu(RESULT);
      s.if(eq(RESULT, YES), (s) => {
        s.setFlag(TALKED);
        s.healParty();
        say(s, text('fixture:Text_HealerDone'));
      }, (s) => say(s, text('fixture:Text_HealerBye')));
    });
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),
];
```

- `label(id, (s) => …)` defines a label. Every op is a method on `s`, named in camelCase (`lock_all` is
  `s.lockAll()`), with typed operands from the VM's op table, so a typo or a flag where a text goes fails the
  type check. The builder checks the same at run time, and a label must end (`s.end()`, `s.goTo(…)`, `s.return()`).
- Refs: `text(id)`, `flag(id)`, `variable(id)` (`var` is reserved), `movement(id)`, `encounter(id)`, `weather(id)`; `map(id)`,
  `species(id)`, `item(id)`, `trainer(id)`, `sequence(id)` and `mart(id)` where the op names that record (vm `REF_OPERANDS`: `warp`, the bag
  ops, `give_pokemon`, `play_cry`, the battles, …; elsewhere a number or a var), and in
  `s.opensinnohSetVarFromRecord(v, item(id))` for the ROM's common scripts that read a number from a var;
  `label(id)` refers to a label defined elsewhere, for `s.goTo` and `s.call`.
- Branches: `s.if(cond, then, otherwise?)` and `s.switch(v, { 0: …, 1: … }, otherwise?)`. A condition is a flag
  (true when set), `not(cond)`, `eq`/`ne`/`lt`/`le`/`gt`/`ge(v, valueOrVar)`, or `test((s) => s.someCheck(…), 'eq')`
  for any other check op. Branches go into generated labels (`fixture:Quest_Healer/1`) and meet again at the next
  command. That IR:

```
fixture:Quest_Healer::
  lock_all
  face_player
  check_flag flag(fixture:FLAG_TALKED_TO_HELPER)
  go_to_if "eq", label(fixture:Quest_Healer/1)
  message text(fixture:Text_HealerAsk)
  show_yes_no_menu var(fixture:VAR_RESULT)
  compare_var_to_value var(fixture:VAR_RESULT), 0
  go_to_if "eq", label(fixture:Quest_Healer/2)
  message text(fixture:Text_HealerBye)
  wait_button
  go_to label(fixture:Quest_Healer/3)

fixture:Quest_Healer/1::
  message text(fixture:Text_HelperAgain)
  wait_button
  go_to label(fixture:Quest_Healer/3)

fixture:Quest_Healer/2::
  set_flag flag(fixture:FLAG_TALKED_TO_HELPER)
  heal_party
  message text(fixture:Text_HealerDone)
  wait_button
  go_to label(fixture:Quest_Healer/3)

fixture:Quest_Healer/3::
  close_message
  release_all
  end
```

To start from a script of the game, `pnpm opensinnoh eject <label> --pack <mod>` writes it as a module of builder
calls (`ejectLabel`: one call per IR command, compiling back to the same IR). The modder's guide is
[docs/modding.md](../../docs/modding.md).

`test/fixture/scripts/` is the whole fixture pack's `scripts.ir` written this way (it compiles to the same IR).
The op methods are generated: after the VM's `commands.json`, `ref-operands.ts` or `engine-ops.ts` changes, run
`pnpm tsx packages/script/tools/gen-ops.ts`.
