/**
 * HeartGold's own script commands on the path of its new game (docs/research/heartgold-1.md, H2): the ones with no
 * Platinum op of the same meaning (tools/hgss-aliases.ts maps those). Each was read from its pokeheartgold handler; the
 * file and function are named per op. Shared ops run Platinum's handlers by name.
 */
import { baseNs, dexOf, giveItem, levelledWild, markCaught, newGameRecord, pokeBallOf, UNIFORM_FLAG } from '@opensinnoh/contracts';
import { plainMarkup } from '@opensinnoh/text';
import { createEgg, createRandomPokemon, jsonEqual, monGender, PARTY_SIZE, setMoveSlot, type Id, type Mail } from '@opensinnoh/core';
import { bySource, cardStars, createTradeMon, giveOrTakeSeal, isMail, npcTrade, revertForm, scoreCatch, sealsOwned, wirelessCornerKind } from '@opensinnoh/services';
import movementActions from './data/hgss-movements.json' with { type: 'json' };
import { floorEntry, M1B_BANKS, showFloorWindow } from './m1b-ops.ts';
import { battleOutcome, scriptBattle } from './m2a-ops.ts';
import { groupConnection } from './npc-ops.ts';
import type { Handler, Runner } from './runner.ts';

/** Platinum's species-with-article bank (M1B_BANKS.speciesNameWithArticles), HeartGold's msg_0238 through `ScriptGame.banks`. */
const SPECIES_WITH_ARTICLE = 413;

/** constants/flags.h: what takes balls off Elm's table (ScrCmd_PlaceStarterBallsInElmsLab). */
const FLAG_GOT_TM51_FROM_FALKNER = 0x73;
const FLAG_MET_PASSERBY_BOY = 0x99;
/** constants/pokegear_card.h GEARCARD_MAP and GEARCARD_RADIO (bits of SavePokegear.registeredCards). */
const GEARCARD = { map: 1, radio: 2 } as const;
/** constants/phone_contacts.h NUM_PHONE_CONTACTS. */
const PHONE_CONTACTS = 75;

/** The starter app's messages (choose_starter_app.c, msg_0190): 0 asks which one the player takes. */
const STARTER_APP = { bank: 190, prompt: 0 };
/** The naming screen's words (naming_screen.c, msg_0249): 3 asks the rival's name; a trainer's name is up to 7 letters. */
const NAMING = { bank: 249, rivalPrompt: 3, length: 7 };
/** choose_starter.c CreateStarter: the starters are level 5. */
const STARTER_LEVEL = 5;

/** scrcmd_message.c ov01_022067C8: the standard message groups' banks (the day siblings, field moves, the photographer, the marts). */
const STD_MSG_BANKS = [752, 211, 30, 435];
/** LoadPhoneBookEntryI: no phone book entry. */
const NO_PHONE_CONTACT = 0xff;
const SIGNPOST_DIRS = ['up', 'down', 'left', 'right'] as const;
/** The menu entries' bank (msg_0191): "Current Floor" and the floor's line. */
const MENU_ENTRIES = { bank: 191, currentFloor: 16, floor: 17 };
/** NPC_TRADE_KENYA_SPEAROW, and the letter it carries (mail.c CreateKenyaMail): [sentence, word] by Platinum's banks and messages. */
const KENYA = 7;
const KENYA_LETTER = [
  [[450, 7], [442, 60]], // LETTER! Thank you!
  [[450, 15], [442, 82]], // ADVENTURE was fun, wasn't it?
  [[446, 1], [412, 41]], // ZUBAT was the one thing I wanted to avoid...
] as const;
/** MON_DATA_COOL … MON_DATA_TOUGH, in order. */
const CONTEST_VALUES = ['cool', 'beauty', 'cute', 'smart', 'tough', 'sheen'] as const;
/** GiveRandomSeal: the seals before SEAL_MYSTERY, each as likely as the player lacks of 99. */
const RANDOM_SEALS = { kinds: 77, max: 99, given: 3 };
/** ov02_02245BC8: the lighthouse's lamp: when it clicks (SEQ_SE_DP_FW411) and hums (SEQ_SE_DP_F207), and its white light. */
const LAMP = { clicks: [0, 30, 50, 60, 70, 80], hum: 50, lit: 90, out: 48, white: 60, in: 18 };
const SE_LAMP = { click: 2187, hum: 2188 };
/** SEQ_SE_GS_SAIREN, the Rocket hideout's alarm, and the hideout's machines (room models), each run by its Electrode (FLAG_UNK_96B on). */
const SE_SIREN = 2173;
const HIDEOUT_MACHINES = [{ flag: 0x96b, model: 149 }, { flag: 0x96c, model: 152 }, { flag: 0x96d, model: 153 }];
/** sub_02066C1C: the vars of the maps a story edits (VAR_UNK_4036 on) and the number each holds while edited: Mahogany's tree, the Lake of Rage, … */
const EDITED_MAPS = { var: 0x4036, values: [0x6208, 0xf229, 0x0382, 0x1228] };
const SPECIES_DRAGONITE = 149;
/** MON_MALE, MON_FEMALE, MON_GENDERLESS. */
const GENDERS = ['male', 'female', 'none'] as const;
/** obj_partner_poke: the following Pokémon's object id. */
const FOLLOWER = 253;
/** DIR_*. */
const DIRS = ['up', 'down', 'left', 'right'] as const;

export function hgssHandlers(r: Runner): Record<string, Handler> {
  const martOf = (id: string): Id => {
    if (!r.registries.marts.has(id as Id)) throw new Error(`no mart ${id}`);
    return id as Id;
  };
  /** A shared handler, looked up when the command runs (the table is built after this one). */
  const h = (op: string): Handler => r.handlers[op]!;
  const pokegear = () => (r.state.pokegear ??= { cards: 0, contacts: [] });
  const partyMon = (op: string, slot: number) => {
    const m = r.state.party[slot];
    if (!m) throw new Error(`${op}: no Pokémon in party slot ${slot}`);
    return m;
  };
  const sealName =
    (bank: number): Handler =>
    (t, _c, a) => ((t.slots[r.int(a[0])] = r.textOf(r.bankText(r.baseBank(bank), r.val(t, a[1])))), 'continue');
  const kenyaMail = (): Mail => {
    const { heldItem, otName, otId, otGender, species } = npcTrade(r.tables(), KENYA);
    const sentences = KENYA_LETTER.map(([s, w]) => ({ template: r.baseBankText(s[0], s[1]), words: [r.baseBankText(w[0], w[1])] }));
    return { item: heldItem!, writer: { name: otName, id: otId, gender: otGender }, icons: [{ species, form: 0 }], sentences: sentences as Mail['sentences'] };
  };
  const isKenyaMail = (mail: Mail | undefined): boolean => mail !== undefined && jsonEqual(mail, kenyaMail());
  return {
    // scrcmd_c.c ScrCmd_GetTrcardStars (sub_020691E8): the trainer card's stars (services cardStars, NewGame.cardStarFlags);
    // the nurse greets a four-star trainer otherwise.
    get_trcard_stars: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), cardStars(r.state, r.registries)), 'continue'),
    // scrcmd_party.c ScrCmd_GetPartyLeadAlive (Save_GetPartyLeadAlive): the first party slot with a Pokémon that can
    // battle (no Egg, HP left), else 0.
    get_party_lead_alive: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), Math.max(0, r.state.party.findIndex((m) => !m.isEgg && m.hp > 0))), 'continue'),
    // scrcmd_mart.c ScrCmd_MartBuy: the common mart's stock for the badges got (the importer's MART_COMMON, minBadges
    // from its tiers), straight into the list (the script asked BUY / SELL itself); ScrCmd_SpecialMartBuy: the special
    // mart of that number; ScrCmd_MartSell: the bag in sell mode. The operand MartBuy reads is unused.
    mart_buy: (_t, c) => r.openApp(c, { app: 'mart', mart: martOf(`${r.game.ns}:MART_COMMON`), countVar: null, greeting: null, start: 'buy' }, () => {}),
    special_mart_buy: (t, c, a) => r.openApp(c, { app: 'mart', mart: martOf(`${r.game.ns}:MART_SPECIAL_${r.val(t, a[0])}`), countVar: null, greeting: null, start: 'buy' }, () => {}),
    mart_sell: (_t, c) => r.openApp(c, { app: 'mart', mart: martOf(`${r.game.ns}:MART_COMMON`), countVar: null, greeting: null, start: 'sell' }, () => {}),
    // scrcmd_message.c ScrCmd_GetStdMsgNaix: the bank of a standard message group (ov01_022067C8), else 0.
    get_std_msg_naix: (t, _c, a) => (r.setVar(t, r.ref(a[1], 'var'), STD_MSG_BANKS[r.val(t, a[0])] ?? 0), 'continue'),
    // scrcmd_sound.c ScrCmd_PlayCry: PlayCryEx with the species first and the variation second, numbered as Platinum's
    // (PokemonCryMod). The scripts use the plain cry and the two of a weak Pokémon (Moomoo Farm's Miltank, Amphy).
    hg_play_cry: (t, _c, a) => {
      const mod = ({ 0: 'normal', 11: 'pinch', 12: 'pinch-half' } as const)[r.val(t, a[1])];
      if (!mod) throw new Error(`hg_play_cry: no script plays cry variation ${r.val(t, a[1])}`);
      r.audio.playCry(r.source('species', r.val(t, a[0]))!, 0, mod);
      return 'continue';
    },
    // scrcmd_daycare.c ScrCmd_DaycareSanitizeMon: before a party Pokémon is stored, its Griseous Orb goes to the bag
    // (0xFF: no room) and Giratina, Rotom and Shaymin take their plain forms; 0 when done.
    daycare_sanitize_mon: (t, _c, a) => {
      const slot = r.val(t, a[0]);
      const result = (v: number) => (r.setVar(t, r.ref(a[1], 'var'), v), 'continue' as const);
      if (slot === 0xff) return result(0);
      const m = r.state.party[slot];
      if (!m) throw new Error(`daycare_sanitize_mon: no Pokémon in party slot ${slot}`);
      // Items are the base game's (one numbering all games share).
      if (m.heldItem === `${baseNs(r.registries)}:ITEM_GRISEOUS_ORB`) {
        if (!giveItem(r.state, r.registries, m.heldItem, 1)) return result(0xff);
        m.heldItem = null;
      }
      revertForm(r.registries, m);
      return result(0);
    },
    // scrcmd_daycare.c ScrCmd_GetTailDaycareMonSpeciesAndNick (Save_Daycare_BufferTailMonNick): the last Pokémon stored,
    // its nickname in slot 0 and its species to the var.
    get_tail_daycare_mon_species_and_nick: (t, _c, a) => {
      const m = [...(r.state.daycare?.mons ?? [])].reverse().find((d) => d)?.mon;
      if (!m) throw new Error('get_tail_daycare_mon_species_and_nick: the Day Care holds no Pokémon');
      t.slots[0] = plainMarkup(m.nickname ?? r.registries.species.get(m.species)!.name);
      r.setVar(t, r.ref(a[0], 'var'), r.numberOf('species', m.species));
      return 'continue';
    },
    // scrcmd_c.c ScrCmd_ChooseStarter → choose_starter.c: the three Poké Balls on Elm's table (an app on the DS), drawn
    // as the starter choice window. The one taken joins the party: level 5, random PID and IVs, the player as OT, a
    // Poké Ball, met here; the Pokédex records it caught.
    choose_starter: (_t, c) =>
      r.chooseStarter(c, r.plainText(r.bankText(STARTER_APP.bank, STARTER_APP.prompt)), (s) => {
        const state = r.state;
        if (state.party.length >= PARTY_SIZE) throw new Error('choose_starter: the party is full');
        const m = createRandomPokemon(dexOf(r.registries), r.rngSource(), {
          species: s.id,
          level: STARTER_LEVEL,
          trainer: { otId: state.trainerId, otName: state.names.player, otGender: state.gender },
          ball: pokeBallOf(r.registries),
          met: { zone: state.player.zone, level: STARTER_LEVEL, date: r.clock().date },
          heldItem: null,
        });
        state.party.push(m);
        // The first catch of a species scores (GameStats); a base without the record tables keeps none (as the world).
        if (newGameRecord(r.registries).gameRecords) scoreCatch(state, r.registries, m.species);
        else r.log.stub('game-records:none', 'this base has no game record tables (NewGame.gameRecords): records and the trainer score are not kept');
        markCaught(state, r.registries, m);
      }),
    // scrcmd_c.c ScrCmd_GetPersonCoords (Platinum's unused 0x6A): the tile of an object on the map. The following
    // Pokémon (drawn only, so no script may follow its place) counts as under the player.
    unused_06_a: (t, _c, a) => {
      const id = r.val(t, a[0]);
      const o = id === r.game.partnerObject ? r.state.player : r.state.objects.find((x) => x.localId === id);
      if (!o) throw new Error(`get_person_coords: no object ${id} on the map`);
      r.setVar(t, r.ref(a[1], 'var'), o.x);
      r.setVar(t, r.ref(a[2], 'var'), o.z);
      return 'continue';
    },
    // scrcmd_party.c ScrCmd_GetPartyMonSpecies: Platinum's, with a var-or-value slot (0 for an egg). An empty slot of the
    // six reads the party's cleared data, SPECIES_NONE (Party_GetMonByIndex asserts only the slot < 6).
    hg_get_party_mon_species: (t, _c, a) => {
      const slot = r.val(t, a[0]);
      if (slot >= PARTY_SIZE) throw new Error(`hg_get_party_mon_species: no party slot ${slot}`);
      const m = r.state.party[slot];
      r.setVar(t, r.ref(a[1], 'var'), !m || m.isEgg ? 0 : r.numberOf('species', m.species));
      return 'continue';
    },
    // scrcmd_strbuf.c ScrCmd_BufferPartyMonSpeciesNameIndef → BufferBoxMonSpeciesNameWithArticle: the party Pokémon's
    // species with its article ("a CYNDAQUIL"), from the species-with-article bank.
    buffer_party_mon_species_name_indef: (t, _c, a) => {
      const slot = r.val(t, a[1]);
      const m = r.state.party[slot];
      if (!m) throw new Error(`buffer_party_mon_species_name_indef: no party slot ${slot}`);
      t.slots[r.int(a[0])] = r.bankName('species', r.baseBank(SPECIES_WITH_ARTICLE), r.numberOf('species', m.species));
      return 'continue';
    },
    // The Pokégear's registrations (scrcmd_c.c → save_pokegear.c): its cards and its phone book. The Pokégear itself
    // opens in H5.
    register_pokegear_card: (_t, _c, a) => {
      const gear = pokegear();
      const card = r.int(a[0]);
      // SavePokegear_RegisterCard: the phone card (0, and any other number) clears the bits; map 1 and radio 2 set theirs.
      gear.cards = card === GEARCARD.map || card === GEARCARD.radio ? gear.cards | card : 0;
      return 'continue';
    },
    register_gear_number: (t, _c, a) => {
      const n = r.val(t, a[0]) & 0xff;
      if (n < PHONE_CONTACTS && !pokegear().contacts.includes(n)) pokegear().contacts.push(n);
      return 'continue';
    },
    check_registered_phone_number: (t, _c, a) => {
      const n = r.val(t, a[0]) & 0xff;
      r.setVar(t, r.ref(a[1], 'var'), n < PHONE_CONTACTS && (r.state.pokegear?.contacts.includes(n) ?? false) ? 1 : 0);
      return 'continue';
    },
    // scrcmd_c.c ScrCmd_PlaceStarterBallsInElmsLab: the balls still on Elm's table (none once Falkner gave TM51, one once
    // the passer-by boy was met, two with a Pokémon in the party, else three), as props until the next map load.
    place_starter_balls_in_elms_lab: () => {
      const balls = r.tables().starterBalls;
      if (!balls) throw new Error(`place_starter_balls_in_elms_lab: ${r.game.ns} has no NewGame.starterBalls`);
      const flag = (n: number) => r.getFlag(r.source('flags', n)!);
      const n = flag(FLAG_GOT_TM51_FROM_FALKNER) ? 0 : flag(FLAG_MET_PASSERBY_BOY) ? 1 : r.state.party.length > 0 ? 2 : 3;
      for (const p of balls.positions.slice(0, n)) r.field.loadMapProp(balls.prop, p);
      return 'continue';
    },
    // scrcmd_c.c ScrCmd_SetStarterChoice → Save_VarsFlags_SetStarter: VAR_PLAYER_STARTER, as on Platinum.
    set_starter_choice: (t, _c, a) => (r.setVar(t, r.source('vars', r.game.vars.playerStarter)!, r.val(t, a[0])), 'continue'),
    // scrcmd_c.c ScrCmd_NameRival: the naming screen for the rival, seven letters, in this game's words; the var reads
    // 1 when nothing was typed (the scripts ask again). A game beside the base keeps the name in its own slot.
    name_rival: (t, c, a) => {
      const v = r.ref(a[0], 'var');
      const prompt = r.plainText(r.bankText(NAMING.bank, NAMING.rivalPrompt));
      return r.openApp(c, { app: 'naming', kind: 'rival', initial: '', maxLength: NAMING.length, gender: r.state.gender, pokemon: null, prompt }, (result) => {
        if (result.app !== 'naming') throw new Error(`name_rival: got a ${result.app} result`);
        if (result.name !== null) r.setRivalName(result.name);
        r.setVar(t, v, result.name === null ? 1 : 0);
      });
    },
    // scrcmd_message.c ScrCmd_GenderMsgBox: NPCMsg with the male or the female message, by the player's gender.
    gender_msg_box: (t, c, a) => h('message')(t, c, [r.state.gender === 'male' ? a[0]! : a[1]!]),
    // scrcmd_sound.c ScrCmd_PlayFanfare: Platinum's, with a var-or-value sequence.
    hg_play_fanfare: (t, c, a) => h('play_fanfare')(t, c, a),
    // scrcmd_c.c ScrCmd_TouchscreenMenuHide / Show: the touch screen's menu buttons slide away and back while a
    // script asks on the touch screen. One screen, no buttons to move: they do nothing and do not wait.
    touchscreen_menu_hide: () => 'continue',
    touchscreen_menu_show: () => 'continue',
    // scrcmd_c.c ScrCmd_GetMenuChoice: the touch screen's YES/NO (0 yes, 1 no), drawn as the YES/NO window.
    get_menu_choice: (t, c, a) => h('show_yes_no_menu')(t, c, a),
    // scrcmd_c.c ScrCmd_MenuInit / MenuItemAdd / MenuExec: the touch screen's menu of the script's own messages, drawn as
    // the field's menu window: Platinum's init_local_text_menu (the same operands, the bank appended by the decoder),
    // add_menu_entry (message, value) and show_menu. MenuItemAdd's second operand is a help message the touch screen
    // shows under the list (255: none); one screen shows none.
    menu_init: (t, c, a) => h('init_local_text_menu')(t, c, a),
    // scrcmd_c.c ScrCmd_MenuInitStdGmm: MenuInit over the field's menu entries (msg_0191), Platinum's global text menu.
    menu_init_std_gmm: (t, c, a) => h('init_global_text_menu')(t, c, a),
    menu_item_add: (t, c, a) => h('add_menu_entry')(t, c, [a[0]!, a[2]!]),
    menu_exec: (t, c, a) => {
      if (!r.ui.menu) throw new Error('menu_exec without menu_init');
      r.ui.menu.cancelPicksLast = true;
      return h('show_menu')(t, c, a);
    },
    // scrcmd_c.c ScrCmd_GetFriendSprite: the other gender's player sprite (SPRITE_HEROINE for a boy, SPRITE_HERO for a
    // girl), the sprite of the friend (Lyra or Ethan) in an object's sprite var.
    get_friend_sprite: (t, _c, a) => {
      const sprites = r.tables().playerSprite;
      if (!sprites) throw new Error(`get_friend_sprite: ${r.game.ns}'s tables have no playerSprite`);
      const sprite = r.registries.sprites.get(r.state.gender === 'male' ? sprites.female : sprites.male);
      if (sprite?.sourceIndex === undefined) throw new Error('get_friend_sprite: the player sprite has no source index');
      r.setVar(t, r.ref(a[0], 'var'), sprite.sourceIndex);
      return 'continue';
    },
    // scrcmd_c.c ScrCmd_609, the first command of most scenes: the following Pokémon's step is cut short and it
    // stands on its tile. Ours is drawn only (world party-follower.ts): its step ends on its own and never holds a
    // scene up, so the command changes nothing.
    hg_cmd_609: () => 'continue',
    // overlay_26_022599D0.c ov26_022599D8 (ScrCmd_454): a trainer spoken to keeps facing the way they face.
    hg_cmd_454: (t, c, a) => h('set_move_code_for_facing_direction')(t, c, a),
    // The following Pokémon's scene commands (scrcmd_c.c). On the DS it is a map object that scenes pause, place and
    // move; ours is drawn only (world party-follower.ts, docs/decisions.md): it walks the player's trail, comes out
    // on their next step after it joins, and holds no script up, so a scene plays the same with and without it.
    // FollowingPokemonMovement plays its one action on the follower when it is out (FieldHost.partyFollowerAction).
    following_pokemon_movement: (t, _c, a) => {
      const action = movementActions[r.val(t, a[0])];
      if (!action) throw new Error(`following_pokemon_movement: no movement action ${r.val(t, a[0])}`);
      r.field.partyFollowerAction(action);
      return 'continue';
    },
    // ToggleFollowingPokemonMovement pauses (1) or resumes (0) its following; WaitFollowingPokemonMovement waits for its
    // movement; ScrCmd_605 puts it beside the player and ScrCmd_608 plays its coming out. Ours follows on its own
    // rule and holds nothing up: these change nothing.
    // --- the trainers on the Johto expansion's path (docs/research/johto-expansion.md J1) ---
    // scrcmd_battle.c ScrCmd_TrainerBattle → SetupAndStartTrainerBattle: the two enemies (the second 0 or the same for a
    // single or a double), the walking follower's trainer when one walks along. Platinum's start_trainer_battle; the
    // fourth operand changes nothing the scripts on the path read. The third is BATTLE_TYPE_CAN_LOSE (one trainer
    // only): a battle not won heals the party and the script goes on (encounter.c Task_StartEncounter), no blackout.
    trainer_battle: (t, c, a) => {
      if (r.val(t, a[2]) === 0) return h('start_trainer_battle')(t, c, [a[0]!, a[1]!]);
      if (r.val(t, a[1]) !== 0) throw new Error('trainer_battle: a battle that may be lost is against one trainer');
      return scriptBattle(r, t, c, { kind: 'trainer', trainers: [r.record(t, a[0], 'trainers')], wild: [] }, (outcome) => {
        if (outcome === 'lost' || outcome === 'draw') h('heal_party')(t, c, []);
      });
    },
    // ScrCmd_EncounterMusic → FieldBGM_GetEyesMeetForTrainer: the trainer's eyes-meet music (the import's Johto column).
    encounter_music: (t, c, a) => h('play_trainer_encounter_bgm')(t, c, [a[0]!]),
    // ScrCmd_PartyCheckForDouble → HasEnoughAlivePokemonForDoubleBattle: two Pokémon that can battle.
    party_check_for_double: (t, c, a) => h('check_has_two_alive_mons')(t, c, [a[0]!]),
    // scrcmd_c.c ScrCmd_DirectionSignpost (message, type, map, unused var): the signpost of that type with the message
    // printed at once (SetSignpostMap and MAPSIGNCOMMAND_SHOW), as Platinum's draw_signpost_instant_message. The script
    // slides it in next (SetSignpostAction MAPSIGNCOMMAND_WIPE_IN).
    direction_signpost: (t, c, a) => h('draw_signpost_instant_message')(t, c, [a[0]!, a[1]!]),
    // ScrCmd_WaitSignpost → NativeScript_WaitSignpost: A or B, or a direction (the player turns), and 0.
    wait_signpost: (t, c, a) => {
      // The var by its number (the table's operand is a plain u16: VAR_SPECIAL_RESULT in every script).
      const dest = r.source('vars', r.int(a[0]))!;
      return r.pause(c, (input) => {
        const dir = SIGNPOST_DIRS.find((d) => input.pressed.includes(d));
        if (!dir && !input.pressed.includes('a') && !input.pressed.includes('b')) return false;
        if (dir) r.field.turnPlayer(dir);
        r.setVar(t, dest, 0);
        return true;
      });
    },
    // ScrCmd_TrainerTips → NativeScript_WaitTrainerTips: the message printed in the signpost; 2 once it is printed, 0
    // when a direction turns the player first. Platinum's draw_signpost_scrolling_message has an X answer HGSS lacks.
    trainer_tips: (t, c, a) => {
      const p = r.showMessage(t, r.ref(a[0], 'text'), r.textSpeed());
      const dest = r.ref(a[1], 'var');
      return r.pause(c, (input) => {
        const dir = SIGNPOST_DIRS.find((d) => input.pressed.includes(d));
        if (!p.done && !dir) return false;
        if (p.done) r.setVar(t, dest, 2);
        else {
          r.field.turnPlayer(dir!);
          r.setVar(t, dest, 0);
        }
        return true;
      });
    },
    // scrcmd_c.c ScrCmd_LoadPhoneDat: a trainer's phone book entry, 0xFF when it has none. The Pokégear's phone is not
    // part of Johto in Platinum (docs/research/johto-expansion.md decision 8): no trainer is a contact, so none asks for
    // the player's number and there are no phone rematches.
    load_phone_dat: (t, _c, a) => (r.setVar(t, r.ref(a[1], 'var'), NO_PHONE_CONTACT), 'continue'),
    // ScrCmd_GetPhoneBookRematch (PhoneBookTrainerGetRematchInfo): 0, no rematch arranged by phone.
    get_phone_book_rematch: (t, _c, a) => (r.setVar(t, r.ref(a[1], 'var'), 0), 'continue'),
    // scrcmd_c.c ScrCmd_VioletGymInit and ScrCmd_VioletGymElevator → violet.c: the gym's elevator, a platform lift
    // (world platform-lift.ts): lowered on arrival; the coord event on it rides to the other floor.
    violet_gym_init: (t, c, a) => h('init_persisted_map_features_for_platform_lift')(t, c, a),
    violet_gym_elevator: (t, c, a) => h('trigger_platform_lift')(t, c, a),
    // ScrCmd_AzaleaGymInit, _AzaleaGymSpinarak and _AzaleaGymSwitch → azalea.c (world gyms/azalea.ts): a ride along a
    // rope and a switch, both waited for.
    azalea_gym_init: () => (r.field.initMapFeatures('azalea-gym'), 'continue'),
    azalea_gym_spinarak: (_t, c, a) => {
      r.field.rideAzaleaGymSpinarak(r.int(a[0]));
      return r.pause(c, () => r.field.azaleaGymDone());
    },
    azalea_gym_switch: (_t, c, a) => {
      r.field.flipAzaleaGymSwitch(r.int(a[0]));
      return r.pause(c, () => r.field.azaleaGymDone());
    },
    // scrcmd_pokemon_misc.c ScrCmd_GiveTogepiEgg: Elm's Togepi Egg joins the party (nothing with six), knowing
    // Extrasensory in its first free move, else its last.
    give_togepi_egg: () => {
      const { party, trainerId, names, gender, player } = r.state;
      if (party.length >= PARTY_SIZE) return 'continue';
      const ns = baseNs(r.registries);
      const dex = dexOf(r.registries);
      const egg = createEgg(dex, r.rngSource(), {
        species: `${ns}:SPECIES_TOGEPI` as Id,
        trainer: { otId: trainerId, otName: names.player, otGender: gender },
        ball: pokeBallOf(r.registries),
        met: { zone: player.zone, level: 0, date: r.clock().date },
      });
      setMoveSlot(dex, egg, Math.min(egg.moves.length, 3), `${ns}:MOVE_EXTRASENSORY` as Id);
      party.push(egg);
      return 'continue';
    },
    // Ecruteak's Gym (gymmick/ecruteak.c). ScrCmd_ExtinguishEcruteakGymCandle: the candle of the trainer spoken to (1) or of
    // the one who walked up (0) goes out; anywhere else it does nothing but wait a frame.
    ecruteak_gym_init: () => (r.field.initMapFeatures('ecruteak-gym'), 'continue'),
    extinguish_ecruteak_gym_candle: (t, c, a) => {
      const localId = r.int(a[0]) ? t.lastTalked : t.trainer?.localIds[0];
      if (localId === undefined) throw new Error('extinguish_ecruteak_gym_candle: no trainer');
      r.field.extinguishEcruteakGymCandle(localId);
      return r.pause(c, () => r.field.ecruteakGymCandleDone());
    },
    // ScrCmd_BindEcruteakGymCandleToTrainerSprite / Unbind…: the walking trainer's candle goes with her. Ours always does.
    bind_ecruteak_gym_candle_to_trainer_sprite: () => 'continue',
    unbind_ecruteak_gym_candle_from_trainer_sprite: () => 'continue',
    // Cianwood's Gym (gymmick/cianwood.c). ScrCmd_CianwoodGymTurnWinch: 1 when the winch turned, and the waterfall runs dry.
    blackthorn_gym_init: () => (r.field.initMapFeatures('blackthorn-gym'), 'continue'),
    cianwood_gym_init: () => (r.field.initMapFeatures('cianwood-gym'), 'continue'),
    cianwood_gym_turn_winch: (t, c, a) => {
      r.setVar(t, r.ref(a[0], 'var'), r.field.turnCianwoodGymWinch() ? 1 : 0);
      return r.pause(c, () => r.field.cianwoodGymDone());
    },
    // scrcmd_c.c ScrCmd_729 (FollowMon_IsActive): whether the following Pokémon is a map object the script moves. Ours is
    // drawn only (as hg_cmd_609 says), so the scripts take their branch without one.
    hg_cmd_729: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), 0), 'continue'),
    // ScrCmd_730: whether the scene plays without it (none out, or one too big to act): always.
    hg_cmd_730: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), 1), 'continue'),
    // --- Johto's field moves (scr_seq_0146) ---
    // ScrCmd_183: the HM cut-in with a party Pokémon. ScrCmd_560: the obstacle's effect, 0 Cut and 1 Rock Smash, and TRUE
    // to the var when it ends (its others are the following Pokémon's own, which no script reaches without it).
    hg_cmd_183: (t, c, a) => h('play_hm_cut_in')(t, c, a),
    hg_cmd_560: (t, c, a) => {
      const kind = r.val(t, a[0]);
      if (kind > 1) throw new Error(`hg_cmd_560: effect ${kind} is not read yet`);
      return h('start_destroy_obstacle_animation')(t, c, a);
    },
    // ScrCmd_GetFollowPokePartyIndex: the party slot that follows, the first able to battle.
    get_follow_poke_party_index: (t, c, a) => h('get_party_lead_alive')(t, c, a),
    // ScrCmd_RockSmashItemCheck: a wild Pokémon out of the rock, or an item for the script to give.
    rock_smash_item_check: (t, c, a) => {
      const found = r.field.smashedRock();
      const item = found && 'item' in found ? found.item : null;
      r.setVar(t, r.ref(a[1], 'var'), item ? 1 : 0);
      r.setVar(t, r.ref(a[2], 'var'), item ? r.numberOf('items', item) : 0);
      return found && 'wild' in found ? scriptBattle(r, t, c, { kind: 'wild', trainers: [], wild: [found.wild] }) : 'yield';
    },
    // scrcmd_pokemon_misc.c ScrCmd_ScreenShake (x, y, times, ticks): the camera swings along a sine, in world units.
    screen_shake: (t, c, a) => {
      const [x, y, times, ticks] = [r.val(t, a[0]), r.val(t, a[1]), r.val(t, a[2]), r.val(t, a[3])] as const;
      let tick = 0;
      return r.pause(c, () => {
        tick++;
        const swing = Math.sin((2 * Math.PI * (tick % ticks)) / ticks);
        r.field.shakeCamera(x * swing, y * swing);
        return tick >= times * ticks;
      });
    },
    // ScrCmd_WildBattle (species, level, shiny). An expansion's level bands raise it as they do its wild Pokémon.
    wild_battle: (t, c, a) => {
      const shiny = r.int(a[2]) !== 0;
      const level = levelledWild(r.registries, r.state.badges, r.game.ns, r.val(t, a[1]));
      return scriptBattle(r, t, c, { kind: 'static', trainers: [], wild: [{ species: r.record(t, a[0], 'species'), level, ...(shiny ? { shiny } : {}) }] });
    },
    // ScrCmd_GetStaticEncounterOutcome: BATTLE_OUTCOME_*, Platinum's numbers. ScrCmd_StaticWildWonOrCaughtCheck: 0 for
    // either (IsBattleResultStaticWildWin), 1 when the Pokémon is still there.
    get_static_encounter_outcome: (t, c, a) => h('get_battle_result')(t, c, a),
    static_wild_won_or_caught_check: (t, _c, a) => {
      // 1 reads the field's last battle (VAR_BATTLE_RESULT): the hideout's floor asks as it returns from an Electrode.
      const outcome = r.val(t, a[1]) === 1 ? r.field.battleDone()!.outcome : battleOutcome(t, 'static_wild_won_or_caught_check');
      r.setVar(t, r.ref(a[0], 'var'), outcome === 'won' || outcome === 'caught' ? 0 : 1);
      return 'yield';
    },
    // ScrCmd_CreateRoamer (ROAMER_RAIKOU 0, ROAMER_ENTEI 1) and ScrCmd_GiveRibbon (slot, ribbon).
    create_roamer: (t, c, a) => h('activate_roaming_pokemon')(t, c, a),
    give_ribbon: (t, c, a) => h('set_party_mon_ribbon')(t, c, a),
    // ScrCmd_FollowerPokeIsEventTrigger: a Mystery Gift Pokémon that wakes a legend (the Pikachu-coloured Pichu, Celebi). None were given out here.
    follower_poke_is_event_trigger: (t, _c, a) => (r.setVar(t, r.ref(a[2], 'var'), 0), 'continue'),
    // --- the Headbutt tutor in Ilex Forest (scrcmd_move_tutor.c) ---
    unused_02_a: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), r.val(t, a[1])), 'continue'),
    // ScrCmd_656: whether the Pokémon can learn Headbutt.
    hg_cmd_656: (t, _c, a) => {
      const mon = r.state.party[r.val(t, a[0])];
      if (!mon) throw new Error(`hg_cmd_656: no Pokémon in party slot ${r.val(t, a[0])}`);
      r.setVar(t, r.ref(a[1], 'var'), r.tables().headbuttTutor!.includes(mon.species) ? 1 : 0);
      return 'continue';
    },
    // ScrCmd_PokemonSummaryScreen (1: a move to forget for a new one) and ScrCmd_GetMoveSelection: the slot, 4 for none.
    pokemon_summary_screen: (t, c, a) => {
      if (r.int(a[0]) !== 1) throw new Error(`pokemon_summary_screen: mode ${r.int(a[0])} is not read yet`);
      return h('open_summary_screen_teach_move')(t, c, [a[1]!, a[2]!]);
    },
    get_move_selection: (t, c, a) => h('get_summary_selected_move_slot')(t, c, [a[1]!]),
    // ScrCmd_TutorMoveTeachInSlot (PartyMonSetMoveInSlot).
    reset_party_mon_move_slot_unused: (t, _c, a) => {
      const mon = r.state.party[r.val(t, a[0])];
      if (!mon) throw new Error(`reset_party_mon_move_slot_unused: no Pokémon in party slot ${r.val(t, a[0])}`);
      const move = bySource(r.registries, 'moves', r.val(t, a[2]));
      if (!move) throw new Error(`reset_party_mon_move_slot_unused: no move ${r.val(t, a[2])}`);
      setMoveSlot(dexOf(r.registries), mon, r.val(t, a[1]), move);
      return 'continue';
    },
    // scrcmd_party.c ScrCmd_GiveMon (species, level, held item, form, ability, var): Platinum's give_pokemon with the last three new.
    give_mon: (t, c, a) => {
      if (r.val(t, a[3]) || r.val(t, a[4])) throw new Error(`give_mon: a form or an ability of its own (${r.val(t, a[3])}, ${r.val(t, a[4])}) is not supported`);
      return h('give_pokemon')(t, c, [a[0]!, a[1]!, a[2]!, a[5]!]);
    },
    // --- Goldenrod (docs/research/johto-expansion.md J5) ---
    // scrcmd_c.c ScrCmd_NicknameInput: the naming screen for a party Pokémon. 255 is the Bug-Catching Contest's.
    nickname_input: (t, c, a) => h('open_pokemon_naming_screen')(t, c, a),
    // ScrCmd_GetDynamicWarpFloorNo: the floor the lift was entered from (MapNumToFloorNo), 0 the basement.
    get_dynamic_warp_floor_no: (t, _c, a) => {
      const zone = r.state.specialLocation?.zone ?? '';
      // The Lighthouse's lift and the Radio Tower's go between two floors, 0 and 1.
      const tower = /_(LIGHTHOUSE_(1F|LIGHT_ROOM)|RADIO_TOWER_(5F|OBSERVATION_DECK))$/.exec(zone)?.[1];
      const floor = tower ? Number(/ROOM|DECK/.test(tower)) : zone.endsWith('_DEPARTMENT_STORE_BASEMENT') ? 0 : Number(/_DEPARTMENT_STORE_(\d)F$/.exec(zone)?.[1] ?? NaN);
      if (Number.isNaN(floor)) throw new Error(`get_dynamic_warp_floor_no: ${zone || 'no special location'} is no floor of a lift`);
      r.setVar(t, r.ref(a[0], 'var'), floor);
      return 'continue';
    },
    // ScrCmd_ElevatorCurFloorBox (x, y, var, floor): the floor's window beside the lift's menu (BufferDeptStoreFloorNo).
    elevator_cur_floor_box: (t, _c, a) => {
      const entry = (i: number) => r.bankText(MENU_ENTRIES.bank, i);
      t.slots[0] = r.textOf(floorEntry(r, r.val(t, a[3])));
      showFloorWindow(r, t, { x: r.int(a[0]), y: r.int(a[1]) }, r.ref(a[2], 'var'), [entry(MENU_ENTRIES.currentFloor), entry(MENU_ENTRIES.floor)]);
      return 'continue';
    },
    // --- Olivine and Cianwood (docs/research/johto-expansion.md J7) ---
    // scrcmd_strbuf.c ScrCmd_BufferSealName, ScrCmd_BufferSealNamePlural: a seal's number is its name's in the bank (Platinum's are one lower).
    buffer_seal_name: sealName(M1B_BANKS.ballSealNames),
    buffer_seal_name_plural: sealName(M1B_BANKS.ballSealNamesPlural),
    // scrcmd_pokemon_misc.c ScrCmd_GiveRandomSeal: up to three seals into the case, and their ids (0 for none) to the vars.
    give_random_seal: (t, _c, a) => {
      const lacking = Array.from({ length: RANDOM_SEALS.kinds }, (_, i) => RANDOM_SEALS.max - sealsOwned(r.state.sealCase, i + 1));
      const total = lacking.reduce((n, l) => n + l, 0);
      const drawn = new Set<number>();
      while (drawn.size < Math.min(RANDOM_SEALS.given, total)) drawn.add((r.rng() >>> 0) % total);
      const seals = [...drawn].map((n) => lacking.findIndex((l) => (n -= l) < 0) + 1);
      for (const id of seals) giveOrTakeSeal(r.state.sealCase, id, 1);
      for (let i = 0; i < RANDOM_SEALS.given; i++) r.setVar(t, r.ref(a[i], 'var'), seals[i] ?? 0);
      return 'continue';
    },
    // ScrCmd_459 → ov02_02245B80: the lighthouse's lamp comes on: it clicks faster and faster, and white light fills the
    // room. Its beam (field effect 174) is not drawn.
    hg_cmd_459: (_t, c) => {
      const se = (n: number) => r.audio.playSe(r.source('sequences', n)!);
      let tick = 0;
      return r.pause(c, () => {
        if (LAMP.clicks.includes(tick)) se(SE_LAMP.click);
        if (tick === LAMP.hum) se(SE_LAMP.hum);
        if (tick === LAMP.lit) r.field.fade('out', LAMP.out, 'white');
        if (tick === LAMP.lit + LAMP.out + LAMP.white) r.field.fade('in', LAMP.in, 'white');
        return tick++ > LAMP.lit + LAMP.out + LAMP.white && r.field.fadeDone();
      });
    },
    // --- Route 42 to the Lake of Rage (docs/research/johto-expansion.md J8) ---
    // The field task of the Whirlpool field move, with the party slot.
    whirlpool: (t, c, a) => {
      r.field.whirlpool(r.val(t, a[0]));
      return r.pause(c, () => r.field.whirlpoolDone());
    },
    // map_matrix.c's edited maps (scrcmd_c.c ScrCmd_530): each has a var that is this number while it is edited.
    hg_cmd_530: (t, _c, a) => {
      const index = r.val(t, a[0]);
      r.setVar(t, r.source('vars', EDITED_MAPS.var + index)!, r.val(t, a[1]) ? EDITED_MAPS.values[index]! : 0);
      return 'continue';
    },
    // ScrCmd_MultiBattle (partner, enemy, enemy, …): Platinum's tag battle.
    multi_battle: (t, c, a) => h('start_tag_battle')(t, c, a.slice(0, 3)),
    // ScrCmd_708: a trap in the hideout's floor. ScrCmd_709: the alarm of its Persian statues, while the siren sounds.
    hg_cmd_708: (t, c, a) => {
      const kind = (['shock', 'gas', 'rock'] as const)[r.val(t, a[0])];
      if (!kind) throw new Error(`hg_cmd_708: no trap ${r.val(t, a[0])}`);
      r.field.floorTrap(kind);
      return r.pause(c, () => r.field.floorTrapDone());
    },
    hg_cmd_709: (_t, c) => {
      r.field.alarm(r.source('sequences', SE_SIREN)!);
      return r.pause(c, () => r.field.alarmDone());
    },
    // ScrCmd_710: the hideout's three machines run while their Electrode is there.
    hg_cmd_710: () => {
      for (const { flag, model } of HIDEOUT_MACHINES) r.field.stopProp(`${r.game.ns}:prop/room/${model}` as Id, r.getFlag(r.source('flags', flag)!));
      return 'continue';
    },
    // ScrCmd_775: Lance and his Dragonite fly off.
    hg_cmd_775: (t, c, a) => {
      r.field.flyOff(r.source('species', SPECIES_DRAGONITE)!, [r.val(t, a[0]), r.val(t, a[1])]);
      return r.pause(c, () => r.field.flyOffDone());
    },
    // ScrCmd_ScriptOverlayCmd loads and frees a code overlay: nothing here.
    script_overlay_cmd: () => 'continue',
    // ScrCmd_815: which app the touch screen shows after the naming screen. There is one screen here.
    hg_cmd_815: () => 'continue',
    // scrcmd_party.c ScrCmd_MonAddFriendship (amount, slot).
    mon_add_friendship: (t, c, a) => h('increase_party_mon_friendship')(t, c, a),
    // ScrCmd_MonAddContestValue (slot, value 0-5, amount): up to 255, nothing once its sheen is full.
    mon_add_contest_value: (t, _c, a) => {
      const { condition } = partyMon('mon_add_contest_value', r.val(t, a[0]));
      const value = CONTEST_VALUES[r.int(a[1])];
      if (value && condition.sheen < 255) condition[value] = Math.min(255, condition[value] + r.val(t, a[2]));
      return 'continue';
    },
    // scrcmd_daycare.c ScrCmd_UpdateDaycareMonObjects: the Day Care's Pokémon in its yard.
    update_daycare_mon_objects: () => (r.field.showDaycareMons(), 'continue'),
    // ScrCmd_UnsetPhoneCallTrigger: a call that waits (the Day Care's Egg) is dropped. No calls wait here.
    unset_phone_call_trigger: () => 'continue',
    // ScrCmd_622: the way an object faces, up without it.
    hg_cmd_622: (t, _c, a) => {
      const o = r.state.objects.find((x) => x.localId === r.int(a[0]));
      r.setVar(t, r.ref(a[1], 'var'), o ? DIRS.indexOf(o.facing) : 0);
      return 'continue';
    },
    // ScrCmd_255: whether the album has that dress-up photo. There is no album.
    hg_cmd_255: (t, _c, a) => (r.setVar(t, r.ref(a[1], 'var'), 0), 'continue'),
    // ScrCmd_596: whether the following Pokémon is one the scene moves (as hg_cmd_729); 606 readies it for that.
    hg_cmd_596: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), 0), 'continue'),
    hg_cmd_606: () => 'continue',
    // ScrCmd_607: the following Pokémon goes back into its ball before a warp. Ours comes along by itself.
    hg_cmd_607: () => 'continue',
    // --- Blackthorn to the legends (docs/research/johto-expansion.md J10) ---
    // ScrCmd_600: the wait until it is back in its ball. ScrCmd_SetFollowMonInhibitState: whether it may come out.
    hg_cmd_600: () => 'continue',
    set_follow_mon_inhibit_state: () => 'continue',
    // Platinum's own command, but for the following Pokémon (253), on which it does nothing, as above.
    set_movement_type: (t, _c, a) => {
      const object = r.val(t, a[0]);
      if (object !== FOLLOWER) r.field.switchMovementType(object, r.val(t, a[1]));
      return 'continue';
    },
    // ScrCmd_805 sets the sound driver up for the dance's music; ScrCmd_ProcessSoundplate the map's own sounds
    // (the wind on the roof) again after it. Neither is here.
    hg_cmd_805: () => 'continue',
    process_soundplate: () => 'continue',
    // scrcmd_c.c ScrCmd_MoveRelearnerInit (slot): the moves a level gave it once.
    move_relearner_init: (t, c, a) => h('open_move_reminder_menu')(t, c, a),
    get_party_mon_gender_unused: (t, _c, a) => {
      const mon = partyMon('get_party_mon_gender_unused', r.val(t, a[0]));
      r.setVar(t, r.ref(a[1], 'var'), GENDERS.indexOf(monGender(dexOf(r.registries), mon)));
      return 'continue';
    },
    // --- the way to the League (docs/research/johto-expansion.md J11) ---
    // ScrCmd_804: how much of the Pokégear's map shows. There is no Pokégear here.
    hg_cmd_804: () => 'continue',
    // ScrCmd_706: whether the Hall of Fame's own save block is broken (Platinum's check_is_hall_of_fame_corrupted).
    hg_cmd_706: (t, c, a) => h('check_is_hall_of_fame_corrupted')(t, c, a),
    // --- the Radio Tower (docs/research/johto-expansion.md J9) ---
    // scrcmd_17.c ScrCmd_RocketCostumeFlagCheck and ScrCmd_RocketCostumeFlagAction (1 puts Team Rocket's uniform on, 0 off).
    rocket_costume_flag_check: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), r.getFlag(UNIFORM_FLAG) ? 1 : 0), 'continue'),
    rocket_costume_flag_action: (_t, _c, a) => (r.setFlag(UNIFORM_FLAG, r.int(a[0]) === 1), 'continue'),
    // --- the Pokémon lent to the player (npc_trade.c), the Spearow with a letter for a man on Route 31 ---
    // ScrCmd_GiveLoanMon (trade, level, map): the trade's Pokémon joins the party at that level; Kenya carries the letter.
    give_loan_mon: (_t, _c, a) => {
      const { party } = r.state;
      if (party.length >= PARTY_SIZE) throw new Error('give_loan_mon: the party is full');
      const n = r.int(a[0]);
      const mon = createTradeMon(r.registries, npcTrade(r.tables(), n), r.int(a[1]), r.clock().date);
      mon.met.zone = r.source('zones', r.int(a[2]))!;
      if (n === KENYA) mon.mail = kenyaMail();
      party.push(mon);
      markCaught(r.state, r.registries, mon);
      return 'continue';
    },
    // ScrCmd_CheckReturnLoanMon (trade, slot): 0 it may go; 1 another Pokémon; 3 it has a Ball Capsule; 4 the last able one; 2 it holds an item.
    check_return_loan_mon: (t, _c, a) => {
      const { pid, otId } = npcTrade(r.tables(), r.int(a[0]));
      const mon = partyMon('check_return_loan_mon', r.val(t, a[1]));
      const able = r.state.party.filter((m) => !m.isEgg && m.hp > 0).length;
      const answer = mon.pid !== pid || mon.otId !== otId ? 1 : mon.capsule ? 3 : able < 2 ? 4 : mon.heldItem ? 2 : 0;
      r.setVar(t, r.ref(a[2], 'var'), answer);
      return 'continue';
    },
    return_loan_mon: (t, _c, a) => {
      const slot = r.val(t, a[0]);
      partyMon('return_loan_mon', slot);
      r.state.party.splice(slot, 1);
      return 'continue';
    },
    // ScrCmd_KenyaCheck: whether the Pokémon carries Mail (0), or that letter (1).
    kenya_check: (t, _c, a) => {
      const mon = partyMon('kenya_check', r.val(t, a[1]));
      r.setVar(t, r.ref(a[0], 'var'), (r.int(a[2]) === 0 ? isMail(r.registries, mon.heldItem) : isKenyaMail(mon.mail)) ? 1 : 0);
      return 'continue';
    },
    // ScrCmd_KenyaCheckPartyOrMailbox: whether the player still has the letter.
    kenya_check_party_or_mailbox: (t, _c, a) => {
      const mails = [...r.state.party.map((m) => m.mail), ...r.state.mailbox];
      r.setVar(t, r.ref(a[0], 'var'), mails.some(isKenyaMail) ? 1 : 0);
      return 'continue';
    },
    // ScrCmd_MonGiveMail: the Pokémon hands its Mail over.
    mon_give_mail: (t, _c, a) => {
      const mon = partyMon('mon_give_mail', r.val(t, a[0]));
      if (!isMail(r.registries, mon.heldItem)) return 'continue';
      mon.heldItem = null;
      delete mon.mail;
      return 'continue';
    },
    // --- the wireless corners, without wireless ---
    // scrcmd_c.c ScrCmd_840 (map, var): a Pokémon Center, the League's entrance or neither. The way out of the Union Room asks it.
    hg_cmd_840: (t, _c, a) => (r.setVar(t, r.ref(a[1], 'var'), wirelessCornerKind(r.source('zones', r.val(t, a[0]))!)), 'continue'),
    // scrcmd_8.c ScrCmd_465: Platinum's group connection, with typed operands.
    hg_cmd_465: (t, _c, a) => (groupConnection(r, t, r.int(a[0]), (i) => r.val(t, a[i]), (i, v) => r.setVar(t, r.ref(a[i], 'var'), v)), 'continue'),
    toggle_following_pokemon_movement: () => 'continue',
    // --- the in-script save (std_prompt_save) ---
    // scrcmd_c.c ScrCmd_HideSaveStats: the window open_save_info (ShowSaveStats) put up. ScrCmd_WaitButtonOrDelay: A or B, or the frames run out.
    hide_save_stats: (t, c, a) => h('close_save_info')(t, c, a),
    wait_button_or_delay: (t, c, a) => h('wait_ab_press_time')(t, c, a),
    // scrcmd_pokemon_misc.c ScrCmd_GetShinyLeafCount (slot, var): 0, no Pokémon finds a Shiny Leaf here.
    get_shiny_leaf_count: (t, _c, a) => (r.setVar(t, r.ref(a[1], 'var'), 0), 'continue'),
    // --- the player's room, Primo, the marts' deliverymen ---
    // scrcmd_c.c ScrCmd_377: how many letters the PC's Mailbox holds; ScrCmd_376: the Mailbox. Both games share one.
    hg_cmd_377: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), r.state.mailbox.length), 'continue'),
    hg_cmd_376: (t, c, a) => h('scr_cmd_1b3')(t, c, a),
    // scrcmd_c.c ScrCmd_PromptEasyChat (result, word, word): Platinum's, whose first operand is unused.
    prompt_easy_chat: (t, c, a) => h('choose_two_custom_message_words')(t, c, [{ kind: 'int', value: 0 }, ...a]),
    // ScrCmd_PrimoPasswordCheck2: the words as a password for one of Primo's Eggs. Not read yet, so no words are one.
    primo_password_check2: (t, _c, a) => {
      r.log.stub('scripts:primo-eggs', "Primo's passwords for Eggs are not read: no words are one");
      r.setVar(t, r.ref(a[0], 'var'), 0xff);
      return 'continue';
    },
    // scrcmd_12.c ScrCmd_MomGiftCheck: Mom sends nothing here, there is no phone. scrcmd_mystery_gift.c ScrCmd_MysteryGift
    // (stage 1, var): no gift waits; Platinum's deliveryman hands out the save's. So neither of the two is in a Johto mart.
    mom_gift_check: (t, _c, a) => (r.setVar(t, r.ref(a[0], 'var'), 0), 'continue'),
    mystery_gift: (t, _c, a) => {
      if (r.int(a[0]) === 1) r.setVar(t, r.ref(a[1], 'var'), 0);
      return 'continue';
    },
    // scrcmd_20.c ScrCmd_NopVar490 does nothing.
    nop_var490: () => 'continue',
    wait_following_pokemon_movement: () => 'continue',
    hg_cmd_605: () => 'continue',
    hg_cmd_608: () => 'continue',
  };
}
