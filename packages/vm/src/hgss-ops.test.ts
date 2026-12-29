import { describe, expect, it } from 'vitest';
import { parseIR, type Id } from '@opensinnoh/core';
import { UNIFORM_FLAG, type Registries, type ScriptStart } from '@opensinnoh/contracts';
import { Driver, loadFixture, newState, replaceByNumber, testMon } from './test-support.ts';

const LOCAL_BANK = 900;

/** The fixture's registries with a local text bank (LOCAL_BANK: Rest, Stay) for the touch screen's menu. */
function registries(fixture: ReturnType<typeof loadFixture>): Registries {
  const out: Record<string, Map<Id, unknown>> = Object.fromEntries(Object.entries(fixture.registries).map(([k, m]) => [k, new Map(m as Map<Id, unknown>)]));
  out.textBanks!.set('fixture:LOCAL' as Id, { id: 'fixture:LOCAL', sourceIndex: LOCAL_BANK, messages: ['fixture:Rest', 'fixture:Stay'] });
  // The seals' names, singular and plural.
  for (const [n, messages] of [[12, ['fixture:Rest', 'fixture:Stay']], [13, ['fixture:Stay', 'fixture:Rest']]] as const) out.textBanks!.set(`fixture:SEALS_${n}` as Id, { id: `fixture:SEALS_${n}`, sourceIndex: n, messages: [...messages] });
  out.texts!.set('fixture:Slot' as Id, { id: 'fixture:Slot', text: '{var 0}' });
  const naming = ['', '', '', 'HisName'];
  out.textBanks!.set('hgss:NAMING' as Id, { id: 'hgss:NAMING', sourceIndex: 249, messages: naming.map((t) => `hgss:${t || 'Blank'}`) });
  for (const t of new Set(naming)) out.texts!.set(`hgss:${t || 'Blank'}` as Id, { id: `hgss:${t || 'Blank'}`, text: t && 'His name?' });
  out.texts!.set('fixture:Rest' as Id, { id: 'fixture:Rest', text: 'Rest' });
  out.texts!.set('fixture:Stay' as Id, { id: 'fixture:Stay', text: 'Stay' });
  // What the Rocket hideout's commands name by number.
  for (const [i, n] of [0x96b, 0x96c, 0x96d].entries()) out.flags!.set(`fixture:FLAG_MACHINE_${i}` as Id, { id: `fixture:FLAG_MACHINE_${i}`, sourceIndex: n, initial: false, scope: 'saved' });
  for (const n of [0, 1]) out.vars!.set(`fixture:VAR_EDITED_${n}` as Id, { id: `fixture:VAR_EDITED_${n}`, sourceIndex: 0x4036 + n, initial: 0, scope: 'saved' });
  out.flags!.set(UNIFORM_FLAG, { id: UNIFORM_FLAG, sourceIndex: 2409, initial: false, scope: 'saved' });
  out.sequences!.set('fixture:SEQ_SIREN' as Id, { id: 'fixture:SEQ_SIREN', sourceIndex: 2173 });
  out.species!.set('fixture:SPECIES_FLYER' as Id, { ...(out.species!.get('fixture:SPECIES_MOSSLET' as Id) as object), id: 'fixture:SPECIES_FLYER', sourceIndex: 149 });
  replaceByNumber(out, fixture.registries);
  return out as unknown as Registries;
}

/** A driver running `body` as the script `<ns>:S` over the fixture (`hgss`: an add-on game's script beside the base). */
function run(body: string[], edit: (s: ReturnType<typeof newState>) => void = () => {}, ns = 'fixture', start: Partial<ScriptStart> = {}) {
  const fixture = loadFixture();
  const ir = parseIR([`${ns}:S::`, ...body.map((l) => `  ${l}`), '  end', ''].join('\n'));
  const labels = new Map([...fixture.labels, ...Object.entries(ir.labels).map(([id, commands]) => [id as Id, { pack: 'test', commands }] as const)]);
  const state = newState();
  edit(state);
  const d = new Driver(registries(fixture), labels, state);
  d.vm.start({ label: `${ns}:S` as Id, zone: 'fixture:TOWN' as Id, source: 'test', ...start });
  return d;
}

describe("HeartGold's own ops", () => {
  it('get_party_lead_alive is the first Pokémon that can battle, else 0; get_std_msg_naix a standard group\'s bank', () => {
    const { registries } = loadFixture();
    const d = run(['get_party_lead_alive var(fixture:VAR_SCENE)', 'get_std_msg_naix 3, var(fixture:VAR_ROOM_INTRO)'], (s) => {
      s.party = [testMon(registries, 'fixture:SPECIES_MOSSLET', 5), testMon(registries, 'fixture:SPECIES_DRIPLING', 5)];
      s.party[0]!.hp = 0;
    });
    d.until(() => !d.vm.running(), 5);
    expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(1);
    expect(d.state.vars['fixture:VAR_ROOM_INTRO' as Id]).toBe(435);
    const none = run(['get_party_lead_alive var(fixture:VAR_SCENE)']);
    none.until(() => !none.vm.running(), 5);
    expect(none.state.vars['fixture:VAR_SCENE' as Id] ?? 0).toBe(0);
  });

  it("daycare_sanitize_mon takes a Pokémon in any form: only Giratina, Rotom and Shaymin change back", () => {
    const { registries } = loadFixture();
    const d = run(['daycare_sanitize_mon 0, var(fixture:VAR_SCENE)'], (s) => {
      s.party = [{ ...testMon(registries, 'fixture:SPECIES_MOSSLET', 5), form: 2 }];
      s.vars['fixture:VAR_SCENE' as Id] = 7;
    });
    d.until(() => !d.vm.running(), 5);
    expect(d.state.vars['fixture:VAR_SCENE' as Id] ?? 0).toBe(0);
    expect(d.state.party[0]!.form).toBe(2);
  });

  it('gender_msg_box shows the male or the female message', () => {
    const male = run(['gender_msg_box text(fixture:Text_HelperAgain), text(fixture:Text_RoomIntro)', 'wait_button']);
    male.readMessage('Go on, the guide is east of here.');
    const female = run(['gender_msg_box text(fixture:Text_HelperAgain), text(fixture:Text_RoomIntro)', 'wait_button'], (s) => (s.gender = 'female'));
    female.readMessage('Morning light fills the room.');
  });

  it("get_menu_choice is the YES/NO window (0 yes, 1 no); the touch screen's menu ops do not wait", () => {
    const d = run(['touchscreen_menu_hide', 'get_menu_choice var(fixture:VAR_SCENE)', 'touchscreen_menu_show']);
    d.until(() => d.vm.view().yesNo !== null && d.vm.view().yesNo !== undefined, 5);
    d.press('down');
    d.press('a');
    d.until(() => !d.vm.running(), 5);
    expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(1);
  });

  it("the touch screen's menu is the field's menu of the script's own messages", () => {
    const d = run([`menu_init 1, 1, 0, 1, var(fixture:VAR_SCENE), ${LOCAL_BANK}`, 'menu_item_add 0, 255, 7', 'menu_item_add 1, 255, 9', 'menu_exec']);
    d.until(() => d.vm.view().menu !== null, 5);
    expect(d.vm.view().menu!.entries).toEqual(['Rest', 'Stay']);
    // Input starts after 3 ticks (as Platinum's menus).
    for (let i = 0; i < 3; i++) d.tick();
    d.press('down');
    d.press('a');
    d.until(() => !d.vm.running(), 5);
    expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(9);
  });

  it('B picks its last entry, the way out', () => {
    const d = run([`menu_init 1, 1, 0, 1, var(fixture:VAR_SCENE), ${LOCAL_BANK}`, 'menu_item_add 0, 255, 7', 'menu_item_add 1, 255, 9', 'menu_exec']);
    d.until(() => d.vm.view().menu !== null, 5);
    for (let i = 0; i < 3; i++) d.tick();
    d.press('b');
    d.until(() => !d.vm.running(), 5);
    expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(9);
  });

  it("registers the Pokégear's cards and phone numbers once each", () => {
    const d = run([
      'register_gear_number 1',
      'register_gear_number 0',
      'register_gear_number 1',
      'register_gear_number 75',
      'register_pokegear_card 2',
      'register_pokegear_card 1',
      'check_registered_phone_number 0, var(fixture:VAR_SCENE)',
    ]);
    d.until(() => !d.vm.running(), 5);
    expect(d.state.pokegear).toEqual({ cards: 3, contacts: [1, 0] });
    expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(1);
    // The phone card clears the others' bits (SavePokegear_RegisterCard).
    const e = run(['register_pokegear_card 2', 'register_pokegear_card 0']);
    e.until(() => !e.vm.running(), 5);
    expect(e.state.pokegear).toEqual({ cards: 0, contacts: [] });
  });

  it("plays the following Pokémon's one action and holds nothing up", () => {
    const d = run(['hg_cmd_609', 'toggle_following_pokemon_movement 0', 'following_pokemon_movement 55', 'wait_following_pokemon_movement', 'hg_cmd_605 3, 2', 'hg_cmd_608']);
    expect(d.until(() => !d.vm.running(), 3)).toBeLessThanOrEqual(1);
    expect(d.field.calls).toContain('partyFollowerAction jump_near_fast_east');
    expect(d.log.keys.size).toBe(0);
  });

  it("name_rival names the running game's rival: another game's beside the base has its own slot, 1 when nothing is typed", () => {
    const body = ['name_rival var(fixture:VAR_SCENE)', 'buffer_rival_name 1'];
    const answer = (d: ReturnType<typeof run>, name: string | null) => {
      d.until(() => d.vm.view().app !== null, 5);
      d.vm.appDone({ app: 'naming', name });
      d.until(() => !d.vm.running(), 5);
    };
    const add = run(['name_rival var(fixture:VAR_SCENE)'], () => {}, 'hgss');
    const base = { ...add.state.names };
    add.until(() => add.vm.view().app !== null, 5);
    expect(add.vm.view().app).toMatchObject({ app: 'naming', kind: 'rival', maxLength: 7, prompt: 'His name?' });
    answer(add, null);
    expect(add.state.vars['fixture:VAR_SCENE' as Id]).toBe(1);
    expect(add.state.names).toEqual(base);
    const named = run(body, () => {}, 'hgss');
    answer(named, 'SOREN');
    expect(named.state.vars['fixture:VAR_SCENE' as Id] ?? 0).toBe(0);
    expect(named.state.names).toEqual({ ...base, extra: { 'hgss:rival': 'SOREN' } });
    // Read before it is given: a loud failure, never the base's rival.
    expect(() => run(['buffer_rival_name 1'], () => {}, 'hgss').tick()).toThrow(/hgss's rival has no name/);
  });

  it('the lift: the floor it was entered from, 0 the basement; any other place is an error', () => {
    const from = (zone: string) => {
      const d = run(['get_dynamic_warp_floor_no var(fixture:VAR_SCENE)'], (s) => (s.specialLocation = { zone: zone as Id, warp: 0, x: 0, z: 0, facing: 'up' }));
      d.until(() => !d.vm.running(), 5);
      return d.state.vars['fixture:VAR_SCENE' as Id] ?? 0;
    };
    expect(from('hgss:MAP_GOLDENROD_DEPARTMENT_STORE_4F')).toBe(4);
    expect(from('hgss:MAP_GOLDENROD_DEPARTMENT_STORE_BASEMENT')).toBe(0);
    expect(from('hgss:MAP_GOLDENROD_RADIO_TOWER_5F')).toBe(0);
    expect(from('hgss:MAP_GOLDENROD_RADIO_TOWER_OBSERVATION_DECK')).toBe(1);
    expect(() => from('fixture:TOWN')).toThrow(/no floor of a lift/);
  });

  it("rocket_costume_flag_action puts Team Rocket's uniform on and off, _check reads it", () => {
    const d = run(['rocket_costume_flag_action 1', 'rocket_costume_flag_check var(fixture:VAR_SCENE)'], () => {}, 'hgss');
    d.until(() => !d.vm.running(), 5);
    expect(d.state.flags[UNIFORM_FLAG]).toBe(true);
    expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(1);
    const off = run(['rocket_costume_flag_action 0'], (s) => (s.flags[UNIFORM_FLAG] = true), 'hgss');
    off.until(() => !off.vm.running(), 5);
    expect(off.state.flags[UNIFORM_FLAG]).toBeUndefined();
  });

  it('mon_add_contest_value adds up to 255, and nothing once the sheen is full', () => {
    const { registries } = loadFixture();
    const d = run(['mon_add_contest_value 0, 1, 40', 'mon_add_contest_value 0, 2, 250', 'mon_add_contest_value 0, 2, 250', 'mon_add_contest_value 1, 1, 40'], (s) => {
      s.party = [testMon(registries, 'fixture:SPECIES_MOSSLET', 5), testMon(registries, 'fixture:SPECIES_DRIPLING', 5)];
      s.party[1]!.condition.sheen = 255;
    });
    d.until(() => !d.vm.running(), 5);
    expect(d.state.party[0]!.condition).toMatchObject({ beauty: 40, cute: 255 });
    expect(d.state.party[1]!.condition.beauty).toBe(0);
  });

  it('nobody has dress-up photos, and no Pokémon in the slot is an error', () => {
    const d = run(['set_var var(fixture:VAR_SCENE), 9', 'hg_cmd_255 0, var(fixture:VAR_SCENE)']);
    d.until(() => !d.vm.running(), 5);
    expect(d.state.vars['fixture:VAR_SCENE' as Id] ?? 0).toBe(0);
    const e = run(['return_loan_mon 0']);
    expect(() => e.until(() => !e.vm.running(), 5)).toThrow(/no Pokémon in party slot 0/);
  });

  it('trainer_battle that may be lost heals the party on a loss and goes on', () => {
    const { registries } = loadFixture();
    const trainer = [...registries.trainers.values()][0]!.sourceIndex;
    for (const [outcome, hp] of [['lost', 'full'], ['won', 0]] as const) {
      const d = run([`trainer_battle ${trainer}, 0, 1, 0`, 'set_var_from_value var(fixture:VAR_SCENE), 9'], (s) => {
        s.party = [testMon(registries, 'fixture:SPECIES_MOSSLET', 5)];
        s.party[0]!.hp = 0;
      });
      d.field.nextOutcome = outcome;
      d.until(() => !d.vm.running(), 200);
      expect(d.state.party[0]!.hp).toBe(hp === 'full' ? d.state.party[0]!.stats.hp : hp);
      expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(9);
      expect(d.field.calls).not.toContain('blackOut');
    }
  });

  it('give_mon puts the Pokémon in the party and says so; a full party says no', () => {
    const { registries } = loadFixture();
    const fill = (n: number) => (s: ReturnType<typeof newState>) => void (s.party = Array.from({ length: n }, () => testMon(registries, 'fixture:SPECIES_MOSSLET', 5)));
    for (const [n, given] of [[1, 1], [6, 0]] as const) {
      const d = run(['give_mon 1, 5, 0, 0, 0, var(fixture:VAR_SCENE)'], fill(n));
      d.until(() => !d.vm.running(), 5);
      expect([d.state.party.length, d.state.vars['fixture:VAR_SCENE' as Id] ?? 0]).toEqual([n + given, given]);
      // It has the day it was given.
      if (given) expect(d.state.party.at(-1)!.met).toMatchObject({ level: 5, date: '2009-03-22' });
    }
    const form = run(['give_mon 1, 5, 0, 1, 0, var(fixture:VAR_SCENE)'], fill(1));
    expect(() => form.until(() => !form.vm.running(), 5)).toThrow(/not supported/);
  });

  it('wild_battle: its outcome by number; under level rules the Pokémon stands at the wild band', () => {
    const body = ['wild_battle 1, 20, 0', 'get_static_encounter_outcome var(fixture:VAR_SCENE)', 'static_wild_won_or_caught_check var(fixture:VAR_ROOM_INTRO), 0'];
    for (const [outcome, number, still] of [['won', 1, 0], ['caught', 4, 0], ['fled', 5, 1]] as const) {
      const d = run(body);
      d.field.nextOutcome = outcome;
      d.until(() => !d.vm.running(), 200);
      expect(d.field.battles[0]!.wild).toEqual([expect.objectContaining({ level: 20 })]);
      expect([d.state.vars['fixture:VAR_SCENE' as Id], d.state.vars['fixture:VAR_ROOM_INTRO' as Id] ?? 0]).toEqual([number, still]);
    }
  });

  it("create_roamer asks the field for the slot; Ecruteak Gym's candle is the trainer's who walked up, or the one spoken to", () => {
    const d = run(['create_roamer 1', 'ecruteak_gym_init']);
    d.until(() => !d.vm.running(), 5);
    expect(d.field.calls).toEqual(expect.arrayContaining(['activateRoamer 1', 'initMapFeatures ecruteak-gym']));
    const candle = (which: number) => {
      const c = run([`extinguish_ecruteak_gym_candle ${which}`], () => {}, 'fixture', { lastTalked: 3, trainer: { localIds: [4], trainers: ['fixture:TRAINER_A' as Id], sightType: 0 } });
      c.until(() => !c.vm.running(), 5);
      return c.field.calls;
    };
    expect(candle(1)).toEqual(['extinguishEcruteakGymCandle 3']);
    expect(candle(0)).toEqual(['extinguishEcruteakGymCandle 4']);
  });

  it('give_random_seal gives three seals the player lacks, and says which', () => {
    const d = run(['give_random_seal var(fixture:VAR_SCENE), var(fixture:VAR_ROOM_INTRO), var(fixture:VAR_PLAYER_STARTER)'], (s) => {
      // Every seal but the 5th is at 99: only that one is left to draw.
      s.sealCase.counts.fill(99);
      s.sealCase.counts[4] = 0;
    });
    d.until(() => !d.vm.running(), 5);
    expect(d.state.sealCase.counts[4]).toBe(3);
    expect(['VAR_SCENE', 'VAR_ROOM_INTRO', 'VAR_PLAYER_STARTER'].map((v) => d.state.vars[`fixture:${v}` as Id])).toEqual([5, 5, 5]);
  });

  it("Cianwood Gym's winch answers whether it turned, and the script waits for the water", () => {
    const d = run(['cianwood_gym_init', 'cianwood_gym_turn_winch var(fixture:VAR_SCENE)']);
    d.until(() => !d.vm.running(), 5);
    expect(d.field.calls).toContain('turnCianwoodGymWinch');
    expect(d.state.vars['fixture:VAR_SCENE' as Id]).toBe(1);
  });

  it('hg_play_cry plays the plain cry, and the weak ones at the farm and the Lighthouse', () => {
    const d = run(['hg_play_cry 1, 0', 'hg_play_cry 1, 11', 'hg_play_cry 1, 12']);
    d.until(() => !d.vm.running(), 5);
    expect(d.audio.played).toEqual(['cry fixture:SPECIES_MOSSLET', 'cry fixture:SPECIES_MOSSLET pinch', 'cry fixture:SPECIES_MOSSLET pinch-half']);
  });

  it("Route 42 to the Lake of Rage: Whirlpool, the hideout's traps, alarm and machines, Lance's flight wait for the field", () => {
    const d = run(['whirlpool 0', 'hg_cmd_708 0', 'hg_cmd_708 2', 'hg_cmd_709', 'hg_cmd_775 3, 4'], (s) => (s.party = [testMon(loadFixture().registries, 'fixture:SPECIES_MOSSLET', 5)]));
    d.until(() => !d.vm.running(), 20);
    expect(d.field.calls).toEqual(['whirlpool 0', 'floorTrap shock', 'floorTrap rock', expect.stringMatching(/^alarm /), expect.stringMatching(/^flyOff .* 3,4$/)]);
    expect(() => run(['hg_cmd_708 3']).until(() => false, 5)).toThrow(/no trap 3/);
  });

  it("a machine of the hideout stands once its Electrode's flag is set; hg_cmd_530 marks a map as edited", () => {
    const d = run(['hg_cmd_710', 'hg_cmd_530 0, 1', 'hg_cmd_530 1, 0'], (s) => (s.flags['fixture:FLAG_MACHINE_1' as Id] = true));
    d.until(() => !d.vm.running(), 20);
    expect(d.field.calls).toEqual(['stopProp fixture:prop/room/149 false', 'stopProp fixture:prop/room/152 true', 'stopProp fixture:prop/room/153 false']);
    expect([d.state.vars['fixture:VAR_EDITED_0' as Id], d.state.vars['fixture:VAR_EDITED_1' as Id] ?? 0]).toEqual([0x6208, 0]);
  });

  it("the Hall of Fame's commands belong to the running script's game: its own League beside the base game's", () => {
    const edit = (s: ReturnType<typeof newState>) => {
      s.hallOfFame.total = 3;
      s.leagues = { hgss: { first: '2009-03-22', total: 1, entries: [] } };
    };
    const count = (ns: string, change = edit) => {
      const d = run(['get_league_victories var(fixture:VAR_SCENE)'], change, ns);
      d.until(() => !d.vm.running(), 5);
      return d.state.vars['fixture:VAR_SCENE' as Id] ?? 0;
    };
    expect([count('fixture'), count('hgss'), count('hgss', (s) => void (s.hallOfFame.total = 3))]).toEqual([3, 1, 0]);
    const opened = (ns: string, body: string) => {
      const d = run([body], edit, ns);
      d.until(() => !!d.vm.view().app, 5);
      return d.vm.view().app;
    };
    expect(opened('fixture', 'open_pc_hall_of_fame_screen')).toEqual({ app: 'hall-of-fame', mode: 'pc' });
    expect(opened('hgss', 'open_pc_hall_of_fame_screen')).toEqual({ app: 'hall-of-fame', mode: 'pc', league: 'hgss' });
    // A game without a League of its own has nothing to record.
    expect(() => opened('fixture', 'hof_credits 0')).toThrow(/no League of its own/);
  });

  it("hg_cmd_465 is Platinum's group connection: no group is known, the names are empty and none is given", () => {
    const d = run([
      'set_var_from_value var(fixture:VAR_SCENE), 9',
      'hg_cmd_465 0, 1, var(fixture:VAR_SCENE)',
      'hg_cmd_465 1, 1, var(fixture:VAR_ROOM_INTRO)',
      'hg_cmd_465 2, 1, 0',
      'hg_cmd_465 4, var(fixture:VAR_PLAYER_STARTER)',
    ]);
    d.until(() => !d.vm.running(), 5);
    expect(['VAR_SCENE', 'VAR_ROOM_INTRO', 'VAR_PLAYER_STARTER'].map((v) => d.state.vars[`fixture:${v}` as Id] ?? 0)).toEqual([0, 1, 1]);
    expect([...d.log.keys.keys()]).toEqual(['stub:do_group_connection_action']);
  });

  it("wait_button_or_delay waits for A or B, or for its frames; hide_save_stats takes the save's window away", () => {
    const d = run(['wait_button_or_delay 30', 'wait_button_or_delay 30', 'hide_save_stats']);
    const idle = (ticks: number) => { for (let i = 0; i < ticks; i++) d.tick(); };
    idle(25);
    expect(d.vm.running()).toBe(true);
    d.press('b');
    idle(25);
    expect(d.vm.running()).toBe(true);
    idle(10);
    expect(d.vm.running()).toBe(false);
    expect([...d.log.keys.keys()]).toEqual([]);
  });

  it('get_shiny_leaf_count is 0: no Pokémon finds one here', () => {
    const d = run(['set_var_from_value var(fixture:VAR_SCENE), 1', 'get_shiny_leaf_count 0, var(fixture:VAR_SCENE)']);
    d.until(() => !d.vm.running(), 5);
    expect(d.state.vars['fixture:VAR_SCENE' as Id] ?? 0).toBe(0);
  });

  it("a seal's number is its name's in HeartGold's banks", () => {
    const d = run(['buffer_seal_name 0, 1', 'message text(fixture:Slot)', 'wait_button', 'buffer_seal_name_plural 0, 1', 'message text(fixture:Slot)', 'wait_button']);
    d.until(() => d.vm.view().message?.text === 'Stay', 100);
    for (let i = 0; i < 20; i++) d.tick();
    d.press('a');
    d.until(() => d.vm.view().message?.text === 'Rest', 100);
  });

  it("the Mailbox's letters are counted; no gift waits with a mart's deliverymen", () => {
    const d = run(
      ['VAR_SCENE', 'VAR_ROOM_INTRO', 'VAR_PLAYER_STARTER'].map((v) => `set_var_from_value var(fixture:${v}), 7`).concat(['hg_cmd_377 var(fixture:VAR_SCENE)', 'mom_gift_check var(fixture:VAR_ROOM_INTRO)', 'nop_var490 var(fixture:VAR_ROOM_INTRO)', 'mystery_gift 0', 'mystery_gift 1, var(fixture:VAR_PLAYER_STARTER)', 'mystery_gift 7']),
      (s) => void (s.mailbox = [{} as (typeof s.mailbox)[number], {} as (typeof s.mailbox)[number]]),
    );
    d.until(() => !d.vm.running(), 5);
    expect(['VAR_SCENE', 'VAR_ROOM_INTRO', 'VAR_PLAYER_STARTER'].map((v) => d.state.vars[`fixture:${v}` as Id] ?? 0)).toEqual([2, 0, 0]);
    expect([...d.log.keys.keys()]).toEqual([]);
  });
});
