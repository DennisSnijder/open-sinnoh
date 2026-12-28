import { describe, expect, it } from 'vitest';
import { parseIR, type Id } from '@opensinnoh/core';
import { SAVING_TICKS, styleMark, type SaveWrite } from '@opensinnoh/contracts';
import { hitChoice, choiceRects } from '@opensinnoh/text';
import { Driver, loadFixture, newState, testMon } from './test-support.ts';
import { coverage, implementedOps } from './coverage.ts';
import { ENGINE_OPS } from './engine-ops.ts';
import { COMMAND_BY_NAME } from './commands.ts';
import { HEARTGOLD_COMMANDS } from './hgss-commands.ts';

const fixture = loadFixture();
const driver = () => new Driver(fixture.registries, fixture.labels, newState());

describe('VM on the fixture scripts', () => {
  it('runs the whole guide scene: movement, messages, starter choice by d-pad and touch, yes/no loop', () => {
    const d = driver();
    d.vm.start({ label: 'fixture:Town_GuideScene', zone: 'fixture:TOWN', source: 'coord' });
    expect(d.vm.running()).toBe(true);
    d.readMessage('Wait! You should not walk into\nthe tall grass alone.');
    expect(d.field.calls.slice(0, 3)).toEqual(['lockAll', 'applyMovement 0 fixture:MV_GUIDE_APPROACH', 'applyMovement 255 fixture:MV_PLAYER_FACE_EAST']);
    d.readMessage('Take one of these companions.\nWhich one will you pick?');

    // The briefcase scene (starter-scene.test.ts): its line, then a ball by d-pad and A, and YES.
    d.readMessage('Three companions wait in these lanterns.');
    d.until(() => d.vm.view().panel.kind === 'choice');
    const panel = d.vm.view().panel;
    expect(panel.kind === 'choice' && panel.options.map((o) => o.label)).toEqual(['Mosslet', 'Emberkit', 'Dripling']);
    d.press('down');
    expect(d.vm.view().panel).toMatchObject({ cursor: 1 });
    d.press('a');
    expect(d.vm.view().panel.kind).toBe('idle');
    d.until(() => d.vm.view().yesNo !== null);
    d.press('a');

    // "Is this the one?" → No: back to the choice.
    d.until(() => d.vm.view().message?.text === 'Is this the one you want?' && d.vm.view().yesNo !== null);
    expect(d.vm.view().starterScene).toBeUndefined();
    d.press('down');
    expect(d.vm.view().yesNo).toEqual({ yes: 'YES', no: 'NO', cursor: 1 });
    d.press('a');
    d.readMessage('Three companions wait in these lanterns.');
    d.until(() => d.vm.view().panel.kind === 'choice');

    // This time pick by touch: a tap on the third option (touch must be new this tick), then YES.
    const r = choiceRects(3)[2]!;
    expect(hitChoice(3, { x: r.x + 1, y: r.y + 1 })).toBe(2);
    d.tick({ touch: { x: r.x + 1, y: r.y + 1 } });
    expect(d.vm.view().panel.kind).toBe('idle');
    d.until(() => d.vm.view().yesNo !== null);
    d.press('a');
    d.until(() => d.vm.view().message?.text === 'Is this the one you want?' && d.vm.view().yesNo !== null);
    d.press('a'); // yes

    d.readMessage('Take good care of it, Ari!');
    d.until(() => !d.vm.running());
    expect(d.state.party.map((m) => [m.species, m.level, m.otName, m.met])).toEqual([['fixture:SPECIES_DRIPLING', 5, 'Ari', { zone: 'fixture:TOWN', level: 5, date: '2009-03-22' }]]);
    expect(d.state.pokedex.caught).toEqual(['fixture:SPECIES_DRIPLING']);
    expect(d.state.vars).toEqual({ 'fixture:VAR_PLAYER_STARTER': 3, 'fixture:VAR_SCENE': 1 });
    expect(d.field.calls).toContain('applyMovement 0 fixture:MV_GUIDE_LEAVE');
    expect(d.field.calls.at(-1)).toBe('releaseAll');
    expect(d.vm.view()).toEqual({ message: null, yesNo: null, menu: null, panel: { kind: 'idle', title: '' }, app: null });
  });

  it('Room_Helper branches on its flag', () => {
    const d = driver();
    d.vm.start({ label: 'fixture:Room_Helper', zone: 'fixture:ROOM', lastTalked: 0, source: 'object' });
    d.readMessage('Good morning, Ari!\nThe guide is waiting outside.');
    d.until(() => !d.vm.running());
    expect(d.state.flags).toEqual({ 'fixture:FLAG_TALKED_TO_HELPER': true });
    expect(d.field.calls).toContain('facePlayer 0');
    d.vm.start({ label: 'fixture:Room_Helper', zone: 'fixture:ROOM', lastTalked: 0, source: 'object' });
    d.readMessage('Go on, the guide is east of here.');
    d.until(() => !d.vm.running());
  });

  it('onFrame intro sets its var so it does not fire again', () => {
    const d = driver();
    d.vm.start({ label: 'fixture:Room_OnFrame_Intro', zone: 'fixture:ROOM', source: 'frame' });
    d.readMessage('Morning light fills the room.');
    d.until(() => !d.vm.running());
    expect(d.state.vars['fixture:VAR_ROOM_INTRO']).toBe(1);
  });

  it('runImmediate runs a map script to completion now', () => {
    const d = driver();
    d.vm.runImmediate({ label: 'fixture:Town_OnTransition', zone: 'fixture:TOWN', source: 'transition' });
    expect(d.state.vars).toEqual({ 'fixture:VAR_OBJ_GFX_ID_0': 3, 'fixture:VAR_MAP_LOCAL_0': 1 });
    expect(d.vm.running()).toBe(false);
  });

  it('{clear} waits for a button and starts a new page', () => {
    const d = driver();
    d.vm.start({ label: 'fixture:Room_TV', zone: 'fixture:ROOM', source: 'bg' });
    d.readMessage('A show about lanterns is on.');
    // The press clears the box (and, being a fresh press, arms speed-up); the next tick prints on. As on the DS
    // the cleared window reaches the screen with that next char (render_text.c: VRAM copies on RENDER_PRINT).
    expect(d.vm.view().message?.text).toBe('A show about lanterns is on.');
    d.tick();
    expect(d.vm.view().message?.text).toBe('I');
    d.readMessage('It is very calm.');
  });

  it("the clear's save message shows with the turning dial, a picture every eight ticks, until it is taken away", () => {
    const d = driver();
    const text = 'fixture:CommonStrings_Text_SavingDontTurnOffThePower' as Id;
    d.vm.clearMessage(text, [], 0);
    expect(d.vm.view().savingIcon).toBe(0);
    d.vm.clearMessage(text, [], 8 * 7);
    expect(d.vm.view().savingIcon).toBe(7);
    d.vm.clearMessage(text, [], 8 * 8);
    expect(d.vm.view().savingIcon).toBe(0);
    d.vm.clearMessage(null, [], null);
    expect(d.vm.view().savingIcon).toBeUndefined();
    expect(d.vm.view().message).toBeNull();
  });

  it('the waiting arrow bobs while the text waits to go on, and only then', () => {
    const d = driver();
    d.vm.start({ label: 'fixture:Room_TV', zone: 'fixture:ROOM', source: 'bg' });
    const arrow = () => d.vm.view().message?.arrow;
    d.until(() => d.vm.view().message?.waitingForInput === true);
    // Nine render calls a picture, two calls a tick: 0, 1, 2, 1.
    const seen = Array.from({ length: 19 }, () => [arrow(), d.tick()][0]);
    expect(seen.join('')).toBe('0000011112222211110');
    d.readMessage('A show about lanterns is on.');
    d.tick();
    expect(arrow()).toBeUndefined();
  });

  it('prints at the DS normal speed and resumes one tick after a wait ends', () => {
    const d = driver();
    d.vm.start({ label: 'fixture:Room_OnFrame_Intro', zone: 'fixture:ROOM', source: 'frame' });
    d.tick(); // lock_all yields
    d.tick(); // set var, message starts; 2 render calls: first char
    expect(d.vm.view().message?.text).toBe('M');
    d.tick();
    d.tick();
    expect(d.vm.view().message?.text).toBe('Mo'); // 1 char per 4 render calls = per 2 ticks
    // Holding A after a fresh press speeds printing up to one char per render call.
    d.tick({ pressed: ['a'], held: ['a'] });
    const before = d.vm.view().message!.text.length;
    d.tick({ held: ['a'] });
    expect(d.vm.view().message!.text.length).toBe(before + 2);
    d.until(() => d.vm.view().message?.waitingForInput === true);
    // wait_button is waiting; the press is seen on this tick, close_message runs on the next one.
    d.press('a');
    expect(d.vm.view().message).not.toBeNull();
    d.tick();
    expect(d.vm.view().message).toBeNull();
  });
});

describe('VM semantics', () => {
  it('wait_button: a d-pad press turns the player and ends the wait', () => {
    const d = driver();
    d.vm.start({ label: 'fixture:Room_OnFrame_Intro', zone: 'fixture:ROOM', source: 'frame' });
    d.until(() => d.vm.view().message?.waitingForInput === true);
    d.press('left');
    expect(d.field.calls).toContain('turnPlayer left');
    expect(d.vm.view().message?.waitingForInput).toBe(false);
  });

  const run = (ir: string, setup?: (d: Driver) => void) => {
    const labels = new Map([...fixture.labels, ...Object.entries(parseIR(ir).labels).map(([id, commands]) => [id as Id, { pack: 'test', commands }] as const)]);
    const d = new Driver(fixture.registries, labels, newState());
    setup?.(d);
    return d;
  };

  it('script parameters start in VAR_0x8000.. (decomp FieldSystem_SetScriptParameters)', () => {
    const d = run(`
test:Params::
  set_var_from_var var(fixture:VAR_SCENE), var(fixture:VAR_MSG_PRE)
  set_var_from_var var(fixture:VAR_ROOM_INTRO), var(fixture:VAR_MSG_POST)
  end
`);
    d.vm.start({ label: 'test:Params', zone: 'fixture:TOWN', source: 'field-move', params: [3, 9] });
    d.until(() => !d.vm.running());
    expect(d.state.vars).toEqual({ 'fixture:VAR_SCENE': 3, 'fixture:VAR_ROOM_INTRO': 9 });
  });

  it("a moment's parameters are the base game's vars in another game's zone too, where a field script's are that game's", () => {
    const vars = new Map(fixture.registries.vars).set('hgss:VAR_8000' as Id, { id: 'hgss:VAR_8000' as Id, sourceIndex: 0x8000, initial: 0, scope: 'temp' });
    const labels = new Map([['test:Read' as Id, { pack: 'test', commands: parseIR(`
test:Read::
  set_var_from_var var(fixture:VAR_SCENE), var(fixture:VAR_MSG_PRE)
  set_var_from_var var(fixture:VAR_ROOM_INTRO), var(hgss:VAR_8000)
  end
`).labels['test:Read']! }]]);
    for (const [source, vars_] of [['moment', { 'fixture:VAR_SCENE': 7 }], ['item', { 'fixture:VAR_ROOM_INTRO': 7 }]] as const) {
      const d = new Driver({ ...fixture.registries, vars }, labels, newState());
      d.vm.start({ label: 'test:Read', zone: 'hgss:MAP_NEW_BARK', source, params: [7] });
      d.until(() => !d.vm.running());
      expect(d.state.vars).toEqual(vars_);
    }
  });

  it('call stack, conditions, common scripts as a concurrent sub-context', () => {
    const d = run(`
test:Main::
  set_var_from_value var(fixture:VAR_SCENE), 5
  compare_var_to_value var(fixture:VAR_SCENE), 3
  call_if "gt", label(test:Sub)
  call_common_script label(test:Common)
  check_flag flag(fixture:FLAG_HIDE_GUIDE)
  go_to_if "eq", label(test:Flagged)
  end

test:Sub::
  add_var var(fixture:VAR_SCENE), 10
  return

test:Common::
  set_flag flag(fixture:FLAG_HIDE_GUIDE)
  return_common_script
  wait_time 3, var(fixture:VAR_RESULT)
  set_var_from_value var(fixture:VAR_ROOM_INTRO), 7
  end

test:Flagged::
  set_var_from_value var(fixture:VAR_ROOM_INTRO), 9
  end
`);
    d.vm.start({ label: 'test:Main', zone: 'fixture:TOWN', source: 'test' });
    d.tick();
    // Main waits on the sub context, which ran in the same tick until its wait_time.
    expect(d.state.vars['fixture:VAR_SCENE']).toBe(15);
    expect(d.state.flags['fixture:FLAG_HIDE_GUIDE']).toBe(true);
    d.tick(); // main sees return_common_script (resume tick, no command)
    d.tick(); // main runs on: Flagged sets 9
    expect(d.state.vars['fixture:VAR_ROOM_INTRO']).toBe(9);
    expect(d.vm.running()).toBe(true); // sub is still in wait_time
    d.until(() => !d.vm.running());
    expect(d.state.vars['fixture:VAR_ROOM_INTRO']).toBe(7);
  });

  it('a push onto a full call stack is dropped', () => {
    const d = run(`
test:Deep::
  add_var var(fixture:VAR_SCENE), 1
  compare_var_to_value var(fixture:VAR_SCENE), 25
  call_if "lt", label(test:Deep)
  add_var var(fixture:VAR_ROOM_INTRO), 1
  return
`);
    d.vm.start({ label: 'test:Deep', zone: 'fixture:TOWN', source: 'test' });
    d.tick();
    // 19 frames return normally, then the empty-stack return stops the script.
    expect(d.state.vars['fixture:VAR_ROOM_INTRO']).toBe(20);
    expect(d.vm.running()).toBe(false);
  });

  it('logs a dropped call-stack push', () => {
    const d = run(`
test:Deep::
  add_var var(fixture:VAR_SCENE), 1
  compare_var_to_value var(fixture:VAR_SCENE), 25
  call_if "lt", label(test:Deep)
  return
`);
    d.vm.start({ label: 'test:Deep', zone: 'fixture:TOWN', source: 'test' });
    d.tick();
    expect(d.log.keys.get('vm:call-stack-overflow')).toBeGreaterThan(0);
  });

  it('show_start_menu and X in a button wait request the start menu once the script ends', () => {
    const d = run(`
test:Menu::
  show_start_menu
  wait_time 2, var(fixture:VAR_RESULT)
  end
`);
    d.vm.start({ label: 'test:Menu', zone: 'fixture:TOWN', source: 'test' });
    d.tick();
    expect(d.vm.takeStartMenuRequest()).toBe(false);
    d.until(() => !d.vm.running());
    expect(d.vm.takeStartMenuRequest()).toBe(true);
    expect(d.vm.takeStartMenuRequest()).toBe(false);

    const w = driver();
    w.vm.start({ label: 'fixture:Room_OnFrame_Intro', zone: 'fixture:ROOM', source: 'frame' });
    w.until(() => w.vm.view().message?.waitingForInput === true);
    w.press('x');
    w.until(() => !w.vm.running());
    expect(w.vm.takeStartMenuRequest()).toBe(true);
  });

  it('messages print at the text speed option', () => {
    const fast = driver();
    fast.textSpeed = 1;
    fast.vm.start({ label: 'fixture:Room_OnFrame_Intro', zone: 'fixture:ROOM', source: 'frame' });
    fast.tick();
    fast.tick();
    fast.tick();
    expect(fast.vm.view().message?.text).toBe('Morn'); // 1 char per render call, 2 per tick
  });

  it('buffer_pocket_name reads the pocket-name text (markup kept); player names are escaped', () => {
    const texts = new Map(fixture.registries.texts);
    // Original stand-ins for the imported pocket-name bank (one message per pocket).
    texts.set('platinum:pl_msg_00000396_00003' as Id, { id: 'platinum:pl_msg_00000396_00003' as Id, text: '{color 2}#{color 0}Tools' });
    texts.set('test:Line' as Id, { id: 'test:Line' as Id, text: '{var 1} put it in {var 0}.' });
    const labels = new Map([...fixture.labels, ...Object.entries(parseIR(`
test:Pocket::
  buffer_pocket_name 0, 3
  buffer_player_name 1
  message text(test:Line)
  wait_button
  end
`).labels).map(([id, commands]) => [id as Id, { pack: 'test', commands }] as const)]);
    const state = newState();
    state.names.player = 'A{b}';
    const d = new Driver({ ...fixture.registries, texts }, labels, state);
    d.vm.start({ label: 'test:Pocket', zone: 'fixture:TOWN', source: 'test' });
    d.readMessage(`A{b} put it in ${styleMark({ color: 2, tall: false })}#${styleMark({ color: 0, tall: false })}Tools.`);
  });

  it('lock_all waits for a moving partner follower, then yields', () => {
    const d = run(`
test:Lock::
  lock_all
  set_var_from_value var(fixture:VAR_SCENE), 1
  end
`);
    d.state.hasPartner = true;
    let moving = 3;
    d.field.objectMoving = () => moving > 0;
    d.vm.start({ label: 'test:Lock', zone: 'fixture:TOWN', source: 'test' });
    d.tick();
    d.tick();
    expect(d.state.vars['fixture:VAR_SCENE']).toBeUndefined();
    moving = 0;
    d.tick(); // the wait ends (resume tick, no command)
    d.tick();
    expect(d.state.vars['fixture:VAR_SCENE']).toBe(1);
  });

  it('heal_party restores HP, status and PP (PP Ups included); eggs are left alone', () => {
    const d = run(`
test:Heal::
  heal_party
  end
`);
    const m = testMon(d.registries, 'fixture:SPECIES_MOSSLET', 10);
    Object.assign(m, { hp: 1, status: 'poison', pp: m.pp.map(() => 0), ppUps: m.ppUps.map(() => 3) });
    d.state.party.push(m);
    d.vm.start({ label: 'test:Heal', zone: 'fixture:TOWN', source: 'test' });
    d.tick();
    expect([m.hp, m.status]).toEqual([m.stats.hp, 'none']);
    expect(m.pp).toEqual([56, 48, 40]); // Bop 35, Stare 30, Leaf Tap 25, each +60% (3 PP Ups)
    expect(d.log.keys.get('stub:heal_party')).toBeUndefined();
  });

  it('unclassified ops log once per op and continue; bucket stubs return 0', () => {
    const d = run(`
test:Unknown::
  set_var_from_value var(fixture:VAR_RESULT), 7
  check_step_flag var(fixture:VAR_RESULT)
  check_step_flag var(fixture:VAR_RESULT)
  set_var_from_value var(fixture:VAR_SCENE), 7
  check_has_enough_mon_for_catching_show var(fixture:VAR_SCENE)
  scr_cmd_1e4 var(fixture:VAR_SCENE)
  end
`);
    d.vm.start({ label: 'test:Unknown', zone: 'fixture:TOWN', source: 'test' });
    d.tick();
    expect(d.vm.running()).toBe(false);
    expect(d.log.keys.get('cmd:check_step_flag')).toBe(2); // StubLog dedupes; the VM reports every hit
    expect(d.log.keys.get('stub:check_has_enough_mon_for_catching_show')).toBe(1);
    expect(d.log.keys.get('stub:scr_cmd_1e4')).toBe(1);
    expect(d.state.vars['fixture:VAR_SCENE']).toBeUndefined(); // the stub returned 0 (the initial value)
  });

  it('fade_screen draws the fades with a shape scripts use; one we do not know only darkens, and is logged', () => {
    const d = run(`
test:Fades::
  fade_screen 6, 1, 0, 0
  fade_screen 6, 2, 1, 32767
  fade_screen 6, 1, 20, 0
  fade_screen 6, 1, 17, 0
  fade_screen 6, 1, 12, 0
  end
`);
    d.vm.start({ label: 'test:Fades', zone: 'fixture:TOWN', source: 'test' });
    d.until(() => !d.vm.running());
    expect(d.field.calls.filter((c) => c.startsWith('fade '))).toEqual(['fade out 6 black', 'fade in 12 white', 'fade out 6 black wedge', 'fade in 6 black circle', 'fade out 6 black']);
    expect([...d.log.keys.keys()].filter((k) => k.startsWith('fade-type'))).toEqual(['fade-type:12']);
  });

  it('zone, species, item and trainer operands take a ref as well as a number', () => {
    // The fixture's zones have no sourceIndex: a script reaches them only by ref (as a mod's own records).
    const d = run(`
test:Refs::
  warp map(fixture:GROTTO), 0, 16, 26, 0
  add_item item(fixture:ITEM_TONIC), 2, var(fixture:VAR_RESULT)
  add_item 3, 1, var(fixture:VAR_RESULT)
  check_item item(fixture:ITEM_TONIC), 2, var(fixture:VAR_SCENE)
  buffer_item_name 0, item(fixture:ITEM_CAPTURE_ORB)
  give_pokemon species(fixture:SPECIES_EMBERKIT), 5, 0, var(fixture:VAR_RESULT)
  start_wild_battle species(fixture:SPECIES_MOSSLET), 4
  start_trainer_battle trainer(fixture:TRAINER_HIKER), 0
  start_trainer_battle trainer(fixture:TRAINER_PAIR_A), trainer(fixture:TRAINER_PAIR_B)
  start_trainer_battle 2, 0
  set_var_from_value var(fixture:VAR_0x8004), 2
  start_trainer_battle var(fixture:VAR_0x8004), var(fixture:VAR_0x8005)
  end
`);
    d.vm.start({ label: 'test:Refs', zone: 'fixture:TOWN', source: 'test' });
    d.until(() => !d.vm.running());
    expect(d.field.calls).toContain('warp fixture:GROTTO 16 26 up');
    expect(Object.values(d.state.bag).flat().map((s) => [s.item, s.count])).toEqual(expect.arrayContaining([['fixture:ITEM_TONIC', 2], ['fixture:ITEM_CAPTURE_ORB', 1]]));
    expect(d.state.vars['fixture:VAR_SCENE']).toBe(1);
    expect(d.state.party.map((m) => m.species)).toEqual(['fixture:SPECIES_EMBERKIT']);
    expect(d.field.battles.map((b) => [b.kind, b.trainers, b.wild.map((w) => [w.species, w.level]), b.topology])).toEqual([
      ['static', [], [['fixture:SPECIES_MOSSLET', 4]], undefined],
      ['trainer', ['fixture:TRAINER_HIKER'], [], undefined],
      ['trainer', ['fixture:TRAINER_PAIR_A', 'fixture:TRAINER_PAIR_B'], [], 'trainer-pair'],
      ['trainer', ['fixture:TRAINER_HIKER'], [], undefined],
      // A var operand holding 0 is no trainer, as the number 0 is.
      ['trainer', ['fixture:TRAINER_HIKER'], [], undefined],
    ]);
  });

  it('a ref operand to a missing record, or of the wrong kind, fails loudly', () => {
    const fails = (line: string) => {
      const d = run(`test:Bad::\n  ${line}\n  end\n`);
      d.vm.start({ label: 'test:Bad', zone: 'fixture:TOWN', source: 'test' });
      return () => d.until(() => !d.vm.running());
    };
    expect(fails('warp map(fixture:NOWHERE), 0, 1, 1, 0')).toThrow('unknown zones record fixture:NOWHERE');
    // Only the operands REF_OPERANDS lists take a ref, of their kind.
    expect(fails('warp species(fixture:SPECIES_MOSSLET), 0, 1, 1, 0')).toThrow('warp: operand 1 takes no species(...) ref');
    expect(fails('play_se species(fixture:SPECIES_MOSSLET)')).toThrow('play_se: operand 1 takes no species(...) ref');
    expect(fails('give_pokemon species(fixture:SPECIES_EMBERKIT), species(fixture:SPECIES_EMBERKIT), 0, var(fixture:VAR_RESULT)')).toThrow('operand 2 takes no species(...) ref');
  });

  it('the cry, the Pokémon preview, the eyes-meet music and a given held item take refs too', () => {
    const d = run(`
test:MoreRefs::
  play_cry species(fixture:SPECIES_MOSSLET), 0
  play_cry 3, 0
  draw_pokemon_preview species(fixture:SPECIES_EMBERKIT), 0
  remove_pokemon_preview
  play_trainer_encounter_bgm trainer(fixture:TRAINER_HIKER)
  give_pokemon species(fixture:SPECIES_EMBERKIT), 5, item(fixture:ITEM_TONIC), var(fixture:VAR_RESULT)
  end
`);
    d.vm.start({ label: 'test:MoreRefs', zone: 'fixture:TOWN', source: 'test' });
    d.until(() => !d.vm.running());
    const species = fixture.registries.species;
    const bySource = (n: number) => [...species.values()].find((s) => s.sourceIndex === n)!.id;
    expect(d.audio.played.filter((p) => p.startsWith('cry'))).toEqual(['cry fixture:SPECIES_MOSSLET', `cry ${bySource(3)}`]);
    expect(d.state.pokedex.seen).toContain('fixture:SPECIES_EMBERKIT');
    // The Hiker has no eyes-meet music: logged, by ref as by number.
    expect(d.log.keys.get('audio:trainer-music-missing')).toBe(1);
    expect(d.state.party.map((m) => [m.species, m.heldItem])).toEqual([['fixture:SPECIES_EMBERKIT', 'fixture:ITEM_TONIC']]);
  });

  it('opensinnoh_set_var_from_record: a record by ref to its number, for the common scripts; a record without one fails', () => {
    const d = run(`
test:Number::
  opensinnoh_set_var_from_record var(fixture:VAR_SCENE), item(fixture:ITEM_CAPTURE_ORB)
  opensinnoh_party_follower_movement movement(fixture:MV_PLAYER_FACE_EAST)
  end
`);
    d.vm.start({ label: 'test:Number', zone: 'fixture:TOWN', source: 'test' });
    d.until(() => !d.vm.running());
    expect(d.state.vars['fixture:VAR_SCENE']).toBe(3);
    // The party follower's movement does not wait (the world plays it, drawn only).
    expect(d.field.calls).toContain('partyFollowerMovement fixture:MV_PLAYER_FACE_EAST');
    const bad = run('test:Bad::\n  opensinnoh_set_var_from_record var(fixture:VAR_RESULT), map(fixture:TOWN)\n  end\n');
    bad.vm.start({ label: 'test:Bad', zone: 'fixture:TOWN', source: 'test' });
    expect(() => bad.until(() => !bad.vm.running())).toThrow('fixture:TOWN has no number (sourceIndex)');
  });

  it('opensinnoh_give_poketch_app / opensinnoh_take_poketch_app: a mod app by ref, given once and taken with its state', () => {
    const tally = 'test:APP_TALLY' as Id;
    const watch = 'fixture:POKETCH_APPID_DIGITALWATCH' as Id;
    const registries = { ...fixture.registries, poketchApps: new Map([[tally, { id: tally, name: 'Tally', code: 'test:tally.js' as Id }]]) };
    const labels = new Map([...fixture.labels, ...Object.entries(parseIR(`
test:Give::
  register_poketch_app 0
  opensinnoh_give_poketch_app poketchApp(test:APP_TALLY)
  opensinnoh_give_poketch_app poketchApp(test:APP_TALLY)
  end
test:Take::
  opensinnoh_take_poketch_app poketchApp(test:APP_TALLY)
  opensinnoh_take_poketch_app poketchApp(test:APP_TALLY)
  end
test:Unknown::
  opensinnoh_give_poketch_app poketchApp(test:APP_NONE)
  end
`).labels).map(([id, commands]) => [id as Id, { pack: 'test', commands }] as const)]);
    const d = new Driver(registries as never, labels, newState());
    d.vm.start({ label: 'test:Give', zone: 'fixture:TOWN', source: 'test' });
    d.until(() => !d.vm.running());
    expect(d.state.poketch.apps).toEqual([watch.replace('fixture:', 'platinum:'), tally]);
    d.state.poketch.current = tally;
    d.state.poketch.appState = { [tally]: { taps: 3 } };
    d.vm.start({ label: 'test:Take', zone: 'fixture:TOWN', source: 'test' });
    d.until(() => !d.vm.running());
    expect(d.state.poketch).toMatchObject({ apps: [watch.replace('fixture:', 'platinum:')], current: watch.replace('fixture:', 'platinum:'), appState: {} });
    d.vm.start({ label: 'test:Unknown', zone: 'fixture:TOWN', source: 'test' });
    expect(() => d.until(() => !d.vm.running())).toThrow('unknown poketchApps record test:APP_NONE');
  });

});

describe('one runner, a script profile per game (contracts SCRIPT_GAMES)', () => {
  // A second game beside the fixture: a zone, and a trainer flag numbered as the fixture's (1362), set.
  const town = fixture.registries.zones.get('fixture:TOWN' as Id)!;
  const registries = {
    ...fixture.registries,
    zones: new Map([...fixture.registries.zones, ['heartgold:MAP_NEW_BARK' as Id, { ...town, id: 'heartgold:MAP_NEW_BARK' as Id }]]),
    flags: new Map([...fixture.registries.flags, ['heartgold:FLAG_TRAINER_JOEY' as Id, { id: 'heartgold:FLAG_TRAINER_JOEY' as Id, sourceIndex: 1362, initial: false, scope: 'saved' as const }]]),
    vars: new Map([...fixture.registries.vars, ...['VERSION', 'BEATEN'].map((n) => [`test:VAR_${n}` as Id, { id: `test:VAR_${n}` as Id, initial: 0, scope: 'saved' as const }] as const)]),
  };
  const body = (ns: string) => `
${ns}:Check::
  get_game_version var(test:VAR_VERSION)
  check_trainer_flag 2
  go_to_if "eq", label(${ns}:Beaten)
  end
${ns}:Beaten::
  set_var_from_value var(test:VAR_BEATEN), 1
  end
`;
  const labels = new Map([...fixture.labels, ...['fixture', 'heartgold', 'mod'].flatMap((ns) => Object.entries(parseIR(body(ns)).labels).map(([id, commands]) => [id as Id, { pack: ns, commands }] as const))]);
  const run = (label: string, zone: string) => {
    const state = newState();
    state.flags['heartgold:FLAG_TRAINER_JOEY' as Id] = true;
    const d = new Driver(registries, labels, state);
    d.vm.start({ label: label as Id, zone: zone as Id, source: 'test' });
    d.until(() => !d.vm.running());
    return [state.vars['test:VAR_VERSION' as Id] ?? 0, state.vars['test:VAR_BEATEN' as Id] ?? 0];
  };

  it("a game's label runs with its game: its version, its numbers", () => {
    expect(run('heartgold:Check', 'fixture:TOWN')).toEqual([7, 1]);
    expect(run('fixture:Check', 'heartgold:MAP_NEW_BARK')).toEqual([12, 0]);
  });

  it("a mod's label runs with the game of the zone its thread started in", () => {
    expect(run('mod:Check', 'heartgold:MAP_NEW_BARK')).toEqual([7, 1]);
    expect(run('mod:Check', 'fixture:TOWN')).toEqual([12, 0]);
  });
});

describe('try_save_game', () => {
  it('goes on once the save is written, with 1, or 0 for one that was refused or could not be written', () => {
    const run = (write: boolean | SaveWrite) => {
      const labels = new Map([['fixture:Save' as Id, { pack: 'test', commands: parseIR('fixture:Save::\n  try_save_game var(fixture:VAR_SCENE)\n  end\n').labels['fixture:Save' as Id]! }]]);
      const d = new Driver(fixture.registries, labels, newState(), { exists: () => true, write: () => write, reset: () => {} });
      d.vm.start({ label: 'fixture:Save' as Id, zone: 'fixture:TOWN' as Id, source: 'test' });
      for (let i = 0; i < SAVING_TICKS * 2; i++) d.tick();
      return d;
    };
    const result = (d: Driver) => d.state.vars['fixture:VAR_SCENE' as Id] ?? 0;
    expect([run(true), run(false)].map((d) => [d.vm.running(), result(d)])).toEqual([[false, 1], [false, 0]]);
    for (const [state, value] of [['written', 1], ['failed', 0]] as const) {
      const write: SaveWrite = { state: 'writing' };
      const d = run(write);
      expect(d.vm.running()).toBe(true);
      write.state = state;
      d.until(() => !d.vm.running(), 5);
      expect(result(d)).toBe(value);
    }
  });
});

describe('coverage', () => {
  it('every implemented op is a real command (of a base) or an engine-owned one; fixture ops are all implemented', () => {
    for (const op of implementedOps()) expect(COMMAND_BY_NAME.has(op) || HEARTGOLD_COMMANDS.byName.has(op) || ENGINE_OPS.has(op), op).toBe(true);
    const c = coverage([...fixture.labels.values()].map((l) => l.commands));
    expect(c.usedMissing).toEqual([]);
  });

  it('implements the 94 slice commands (research §7)', () => {
    const slice =
      'end wait_time compare_var_to_value call_common_script return_common_script go_to call return go_to_if call_if set_flag clear_flag check_flag add_var set_var_from_value set_var_from_var message wait_button close_message draw_signpost_instant_message draw_signpost_text_box set_signpost_command wait_for_signpost_done draw_signpost_scrolling_message get_signpost_input show_start_menu show_yes_no_menu play_se wait_se play_cry wait_cry play_fanfare wait_fanfare play_music stop_music play_default_music fade_out_bgm set_bgm apply_movement wait_movement lock_all release_all lock_object add_object remove_object add_free_camera restore_camera face_player get_player_map_pos set_object_flag_is_persistent set_movement_type add_item can_fit_item get_item_pocket give_pokemon return_to_field start_choose_starter_scene save_chosen_starter fade_screen wait_fade_screen warp buffer_player_name buffer_rival_name buffer_item_name buffer_pocket_name buffer_rival_starter_species_name get_player_starter_species check_won_battle start_first_battle get_player_gender heal_party give_running_shoes set_has_partner clear_has_partner set_step_flag load_door_animation wait_for_animation unload_animation play_door_open_animation play_door_close_animation set_object_event_pos set_object_event_movement_type set_object_event_dir set_warp_event_pos get_time_of_day get_random get_player_dir init_size_contest_record give_journal randomize_jubilife_lottery init_daily_random_level set_initial_volume_for_sequence check_item_is_plate buffer_item_name_plural'.split(
        ' ',
      );
    expect(slice.length).toBe(94);
    const impl = new Set(implementedOps());
    expect(slice.filter((op) => !impl.has(op))).toEqual([]);
  });
});
