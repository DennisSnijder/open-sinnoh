# Modding OpenSinnoh

A mod changes the game it runs on: new people, places, quests and battles, changed records, new art. It is a folder of
JSON records, patches to the base game's records and scripts, and players install it as a `.zip` in Options › Data. A
mod holds data and compiled script IR; the only code it can run is its Pokétch apps, each in a sandbox that reaches
nothing but what the game hands it. Scripts are written in TypeScript and compiled to IR when you build the mod.

**New here?** Start with [your first mod](modding-tutorial.md): from an empty folder to a place, a person who talks, a
battle and a Pokémon of your own, step by step. This page is the reference behind it.

A mod is made for a **base** game: `platinum` (the player's own Platinum, imported from their ROM) or `fixture` (the
small original test game in `packs/fixture`, playable with no ROM).

Mods to look into, from small to large. `pnpm opensinnoh dev packs/<name>` plays one:

| Mod | Needs | What it shows |
|---|---|---|
| `packs/demo-mod` | no ROM | One person, a small place with a Pokémon to battle, other starters and a Pokétch app, on the fixture game |
| `packs/platinum-demo` | Platinum | One person's talk replaced, in one script |
| `packs/aurora-isle` | Platinum | A place built from nothing. Its land, models, pictures, light and weather are its own, made by the code in its `source/` folder from two text maps you can edit (`pnpm tsx packs/aurora-isle/source/build.ts`, then `opensinnoh build`); `replays/quest.replay` plays the whole trip |
| `packs/fogbound-valley` | Platinum and HeartGold or SoulSilver | A quest through five foggy areas north of Route 210 that ends in a battle with a Dragonite, made from the game's own maps |

Most examples in this guide are from the Fogbound Valley. You can read them without HeartGold; to play or check that mod,
import the [HGSS asset pack](#mods-that-need-an-add-on) too.

**A mod somebody else made:** `check`, `build`, `test`, `pack` and `dev` run the TypeScript in the mod's `scripts/` on your
computer, with all that you can do there. That is fine for your own mod. To look at a stranger's, install its `.zip` in the
game (Options › Data): the game never runs a mod's TypeScript, and keeps its Pokétch apps in a sandbox. `pnpm opensinnoh
check <mod> --no-build` is safe too: it reads the mod and runs none of it.

Contents: [Quick start](#quick-start) · [The mod folder](#the-mod-folder) · [Ids and namespaces](#ids-and-namespaces) ·
[Records](#records) · [Patches](#patches) · [Scripts in TypeScript](#scripts-in-typescript) ·
[Changing the game's scripts](#changing-the-games-scripts) · [Engine-owned ops](#engine-owned-ops) ·
[Music, windows, weather and the start](#music-windows-weather-and-the-start) ·
[Static encounters](#static-encounters) · [Items that run a script](#items-that-run-a-script) ·
[Battle arenas](#battle-arenas) · [A map of your own](#a-map-of-your-own) · [Mods and saves](#mods-and-saves) ·
[What stays the same](#what-stays-the-same) ·
[Assets, models and characters](#assets-models-and-characters) ·
[Pokétch apps and camera regions](#pokétch-apps-and-camera-regions) · [Limits](#limits) ·
[Testing a mod](#testing-a-mod) · [Commands](#commands) · [ROM content](#rom-content-what-you-may-never-share)

## Quick start

About five minutes. You need the OpenSinnoh checkout set up as in the [README](../README.md#development) (Node 24,
pnpm 10, `pnpm install`) and your Platinum ROM. All commands run from the checkout's root.

1. **Import your game once.** The commands find the base game in `.opensinnoh-cache/platinum` (git-ignored, on your
   machine only). It takes about 20 seconds:

   ```sh
   pnpm opensinnoh import "/path/to/platinum.nds" --output .opensinnoh-cache/platinum
   ```

2. **Make a mod.** This writes `mods/my-mod` (the `mods/` folder is git-ignored) and builds its script:

   ```sh
   pnpm opensinnoh new my-mod
   ```

   It is a complete mod: a line of text, a youngster added to Twinleaf Town beside your house, and his script.

3. **Play it.** Start the dev server and open the **my-mod** link it prints:

   ```sh
   pnpm opensinnoh dev mods/my-mod
   ```

   ```
     ➜  Packs:   http://127.0.0.1:5173/?packs=my-mod
     ➜  my-mod: http://127.0.0.1:5173/?packs=my-mod&at=platinum:MAP_HEADER_TWINLEAF_TOWN,118,887,right
   ```

   A new game starts in Twinleaf Town right beside the youngster, facing him (the intro and the TV program in your
   room are skipped). Talk to him: A, or Z on a keyboard. The place comes from the mod's `dev.json`
   ([below](#the-mod-folder)); the **Packs** link starts a new game in your room as usual.

4. **Change it.** Edit the line in `mods/my-mod/data.json`, or the script in `mods/my-mod/scripts/greeter.ts`, and
   save. The dev server rebuilds the scripts, and the game reloads the mod where you stand ("Reloaded my-mod"), as
   soon as no script, menu or battle is running. Talk to him again to see the change. An edit your game cannot take
   (it removes a flag the game has set, say), or in which `check` finds an error (a script that names a text you
   have not written), is refused with the reason, and the game goes on as it was.

5. **Check and pack it.**

   ```sh
   pnpm opensinnoh check mods/my-mod
   pnpm opensinnoh pack mods/my-mod      # writes mods/my-mod-0.1.0.zip
   ```

   `check` builds the scripts, prints `my-mod: ok (0 errors, 0 warnings, …)` and lists what it found, each with its
   record and field. It leaves out the base game's own findings (on Platinum, about 900 warnings about its unreachable
   labels) and says how many; `--all` shows them. An error keeps players from installing the mod. A warning is something
   that loads but will not do what you may expect: a text too long for the message box, a person who stands outside the
   map, a list that is in `data.json` twice (only the last one counts), a move without an animation.

6. **Install it.** In OpenSinnoh with your game imported, open Options › Data › INSTALL A MOD and pick
   `my-mod-0.1.0.zip`. The mod is listed below: choose MANAGE in its row, then TURN ON. Use opensinnoh.com, or the plain URL of a
   dev server that does not serve the mod (stop `opensinnoh dev mods/my-mod` and run `pnpm dev`): while a dev server
   serves `my-mod`, its copy is the one listed and played.

No ROM at hand? `pnpm opensinnoh new my-mod --base fixture` makes the same mod on the fixture game. The person then
stands beside the door you come out of in the fixture town, and steps 2 to 5 work the same. Its `.zip` can only be
installed on the fixture game, not on Platinum.

## The mod folder

```
mods/my-mod/
  pack.json        the manifest
  data.json        records: new ones, and replacements of the base game's
  patches.json     JSON Patches to the base game's records (optional)
  remove.json      records of its own to remove (optional): [{ "registry": "...", "id": "..." }]
  scripts/*.ts     scripts in TypeScript; helpers in a subfolder (scripts/lib/)
  scripts.ir       the compiled scripts, written by `opensinnoh build`: do not edit
  poketch/*.ts     Pokétch apps (optional), built to the .js beside each by `opensinnoh build`
  tsconfig.json    for your editor's types; not part of the mod
  dev.json         where `opensinnoh dev`'s link starts a new game; not part of the mod
  models/, sprites/, ...   your own files, named from records as `my-mod:<path>`
```

`pack.json`, as `opensinnoh new` writes it:

```json
{
  "id": "my-mod",
  "name": "My Mod",
  "author": "Your name",
  "description": "What your mod adds, in a sentence.",
  "version": "0.1.0",
  "engine": "^1.3.0",
  "base": "platinum",
  "dependencies": { "platinum": "^0.1.0" },
  "loadAfter": ["platinum"]
}
```

- `id`: lowercase letters, digits and dashes. It is the namespace of everything the mod adds and the key players'
  saves remember it by: choose it once.
- `version`: semver. Players' saves keep working across versions within the same major (`0.1.0` to `0.4.2`, `1.0.0`
  to `1.3.0`); a new major is a different mod to a save. See [Mods and saves](#mods-and-saves).
- `engine`: the mod API versions the mod works with. The mod API is 1.3.0 (`ENGINE_VERSION` in `packages/game`).
  `^1.3.0`, as `new` writes it, means 1.3.0 and every later 1.x; a mod that says `^1.0.0` goes on working too. See
  [What stays the same](#what-stays-the-same).
- `base`: the game the mod is for. A mod is loaded after its base and its `dependencies`; `loadAfter` orders it after
  other packs when they are present.
- `dependencies`: the base game and its add-ons only (see [Asset packs](#asset-packs)). A mod cannot depend on another
  mod: players turn mods on and off one by one, so the loader and the installer refuse that, saying so.
- `opens`: an add-on among the `dependencies` whose own places your mod takes the player to, as the `johto` expansion does
  (`"opens": "hgss"`). See [Mods that need an add-on](#mods-that-need-an-add-on). Leave it out otherwise.
- `name`, `author` and `description` show in the player's mod list: plain text of one line, up to 40, 40 and 300
  characters (see [Limits](#limits)).

`dev.json` is `{ "at": "<zone>,<x>,<z>[,<facing>]" }`: `opensinnoh dev` prints a link with `&at=` that starts a
new game on that tile (the app's `?at=`, only with the dev server's `?packs=`). `new` points it beside its person;
point it at whatever you are working on (Developer tools, with `&debug=1`, shows the map and tile you stand on).

A mod lives in `mods/` or in any other folder, such as a repository of your own: `pnpm opensinnoh new my-mod --output
~/my-mods/my-mod`, and the same path after `dev`, `check`, `test` and `pack`. The commands still run from the checkout. In
a mod outside it, they add a link, `node_modules/@opensinnoh/script`, so that its scripts and your editor find the
builder; the mod's `.gitignore` leaves the link out. The checkout's own `packs/` folder holds the project's packs (the
fixture, the demo mods, the Fogbound Valley); use it to read, not for your mods.

## Ids and namespaces

Every record, label and file has an id `namespace:NAME`. The base game's ids are `platinum:` plus the decompilation's
names where there are any (`platinum:MAP_HEADER_ROUTE_210_NORTH`, `platinum:FLAG_HAS_POKEDEX`,
`platinum:SPECIES_DRAGONITE`); a file is `pack:path` (`fogbound-valley:sprites/x.png`).

- **A mod adds records and labels only in its own namespace** (`fogbound-valley:VAR_FOGBOUND_QUEST`). The loader
  refuses a new record or label with any other namespace, so a mod's flags and vars never clash with the base
  game's or another mod's, and a save can tell what belongs to the mod.
- **A mod may change anything**: a record in `data.json` with an existing id replaces that record, a patch edits
  one, and a label with an existing id overrides that label. `remove.json` removes only the mod's own records: saves
  name the base game's (a flag set, a Pokémon caught), so a mod that removed one could not be added to them. To take
  something of the base game away, patch it (hide an object behind a flag, change a record).
- **Nothing may dangle.** Installing a mod checks every reference as `check` does: a record or script naming a species,
  flag or label the game lacks, a static encounter's form its species does not have, or a file of the game that the
  game's own records do not name is refused, with the reason.
- To find the base game's ids, read the decompilation's names (the
  [pokeplatinum](https://github.com/pret/pokeplatinum) project), the import in `.opensinnoh-cache/platinum`
  (`data.json`, `scripts.ir`), or eject a label (below). With `&debug=1`, Developer tools shows the map you are on
  and reads any flag or var.

## Records

`data.json` maps a registry name to a list of records. The registries and their fields are in
`packages/contracts/src/records.ts`; the loader checks every record strictly and `check` names the field that is
wrong. The ones a mod needs most:

| Registry | A record |
|---|---|
| `texts` | `{ "id", "text" }`: `\n` breaks the line, `{clear}` starts a new box, `{var 0}` prints buffer 0 (the player's name after `s.bufferPlayerName(0)`) |
| `flags` | `{ "id", "initial": false, "scope": "saved" }` (`map` flags clear on a map change). `"daily": true` puts a saved one back to `initial` each new day, at midnight or when the game is opened on a later day: a gift or a fight once a day |
| `vars` | `{ "id", "initial": 0, "scope": "saved" }` (`map` vars clear on a map change) |
| `movements` | `{ "id", "steps": [{ "op": "walk_normal_north", "count": 2 }] }`: the decomp's `MOVEMENT_ACTION_*` names, lower-cased; a step's `altitude` flies the object ([below](#flying)) |
| `trainers` | a trainer's class, party, AI, prize and lines ([below](#trainers)); its own defeated flag and approach script to spot the player ([A map of your own](#a-map-of-your-own)) |
| `marts` | what a shop sells: `items` with the badges each needs. `platinum:MART_COMMON` is every Poké Mart's. Patch the game's shops, or open your own from its clerk's script: `s.message(...)`, `s.closeMessageWithoutErasing()`, then `s.pokeMartSpecialties(mart('my-mod:MART_CLUB'))`: the clerk's line stays up as the greeting |
| `staticEncounters` | a scripted wild battle ([below](#static-encounters)) |
| `species`, `moves`, `abilities`, `types` | Pokémon and what they fight with ([below](#species-moves-abilities-and-types)) |
| `pokemonSprites`, `cries` | a species' pictures and its cry, under the species' id ([below](#a-pokémon-of-your-own)) |
| `items` | an item; one can run a script of yours ([below](#items-that-run-a-script)) |
| `moments` | a script that runs by itself after a step, a catch or a battle ([below](#scripts-that-run-by-themselves)) |
| `battleBackgrounds`, `battleTerrains` | a battle's arena and its platforms ([below](#battle-arenas)) |
| `levelRules`, `weathers`, `sequences`, `newGame` | levels that rise with the badges, weather, music, the start of the game ([below](#music-windows-weather-and-the-start)) |
| `zones`, `matrices`, `encounters` | maps and their wild Pokémon ([below](#a-map-of-your-own)) |
| `sprites`, `models` | what people and objects look like ([below](#assets-models-and-characters)) |

The Fogbound Valley's quest state is one saved var and a few flags:

```json
"flags": [{ "id": "fogbound-valley:FLAG_HIDE_GRUNT", "initial": false, "scope": "saved" }],
"vars": [
  { "id": "fogbound-valley:VAR_FOGBOUND_QUEST", "initial": 0, "scope": "saved" },
  { "id": "fogbound-valley:VAR_VALLEY_EXIT", "initial": 0, "scope": "map" }
]
```

Text: one language per mod for now. A mod's text shows as written in an English or a German game. Keep each line
within the DS message box (about 30 characters; the Fogbound Valley's ROM test measures its text in the ROM font).

### Species, moves, abilities and types

Records of your own and patches to the game's work in battle for the player, for wild Pokémon and for trainers and their
AI. Leave `sourceIndex` out of your own: the game numbers them while it runs, and no save holds that number.

- **A move** does what the game's moves with the same `effect` do (`platinum:BATTLE_EFFECT_BURN_HIT` is Ember's), with your
  type, power, accuracy, PP, priority, category, `effectChance`, `target` and `flags`. Of several, the one with the same
  target, category, type and chance is taken. Sketch's and Mimic's effects work for those
  moves alone. It looks like the move that its `animation` names (`"animation": "platinum:MOVE_EMBER"`); without one the
  generic hit plays. A `battleAnimations` record of your own (`move`, `code`) is a script in the game's own animation
  commands as plain numbers, and there is no tool to write one yet: name an animation of the game's. Its `sourceIndex` is a
  number that only the game's own records need: give any.
- **A patch to a game's move** changes the same fields, in battle and in the menus.
- **An ability** says which one it is `like`: `"like": "platinum:ABILITY_LEVITATE"`. In battle it is that ability under your
  name; what the ability does in the field (a lead's effect on wild Pokémon, hatching) does not come with it.
- **A type** has the matchups of its attacks in its own record. What the game's types do against it is a patch to theirs. The
  Move Tester shows your type after the game's, and screens with type icons write its name.
- **A later game's** move, ability or held item, or species, called by its name there (`my-mod:MOVE_SCALD`), does in battle
  what the battle engine knows of it, with your record's numbers.
- **A held item** of your own does nothing in battle otherwise.

`check` warns of what the battle cannot do (a move with an effect no move of the game has only deals damage). In the
game it is logged once in the console (`[stub] battle:moves:my-mod:MOVE_…`), and the battle goes on.

### A Pokémon of your own

It is three records with the same id: `species` (its numbers), `pokemonSprites` (its pictures) and `cries` (its cry, which
may be the `sequence` and `bank` of one of the game's). The [tutorial](modding-tutorial.md#3-a-pokémon-a-move-and-an-item)
has all three in full. The pictures are PNGs with a clear background:

- `atlas` and `shinyAtlas`: 160 wide, and 80 high for each row. A row is two 80×80 frames side by side, which `frames`
  names 0 and 1. `front` and `back` say at which `y` their row starts. A species whose female looks different has
  `frontFemale` and `backFemale` rows.
- `icon`: 32×64, two 32×32 pictures one below the other.
- To walk behind the player or stand in a map it needs a field sprite too ([Assets](#assets-models-and-characters)).

### Trainers

A `party` has one to six Pokémon: `species`, `level`, `ivs` (0 to 255, how good they all are), and if you like `moves` and
`item`. `pid` and `otId` decide nature, gender and shininess: any two different numbers. `messages` names a text for each
moment:

| Line | When |
|---|---|
| `defeat` | the trainer is beaten, still on the battle's screen |
| `firstDamage`, `activeBattlerHalfHp`, `lastBattler`, `lastBattlerHalfHp` | during a single battle |
| `doubleBattleDefeat1`, `doubleBattleDefeat2` | a trainer with `"double": true` is beaten: one line for each of the two, in place of `defeat`. The lines during a battle never show in a double battle |

The game's own trainers have more (`preBattle`, `postBattle`, …), which its common scripts read. Your script says what comes
before and after the battle itself.

## Patches

`patches.json` holds [JSON Patches](https://datatracker.ietf.org/doc/html/rfc6902) to the records of the packs below
the mod: `{ "registry", "id", "operations": [...] }`. This is how a mod puts a person into a base game's map without
replacing the whole zone. The Fogbound Valley's elder on Route 210:

```json
{
  "registry": "zones",
  "id": "platinum:MAP_HEADER_ROUTE_210_NORTH",
  "operations": [
    { "op": "test", "path": "/sourceIndex", "value": 363 },
    {
      "op": "add",
      "path": "/events/objects/-",
      "value": { "localId": 100, "sprite": "platinum:OBJ_EVENT_GFX_OLD_MAN", "movementType": 17, "trainerType": 0,
                 "label": "fogbound-valley:Route210North_Elder", "facing": "right", "data": [0, 0, 0],
                 "range": { "x": 0, "z": 0 }, "x": 547, "z": 525, "y": 0 }
    }
  ]
}
```

- **Start with a `test` operation.** It checks that the record is the one you mean (here, the zone's number in the
  ROM). If it ever differs, the mod is refused with the reason instead of patching something else. Do not test a name
  or a text: a French or German Platinum has its own.
- An object event: `localId` is the object's number in the zone, 0–255. Two packs that put the same one into a zone do
  not load together (the game names both), so pick an unusual one between 100 and 255; `opensinnoh new` picks one from
  your mod's id that no pack in your checkout uses there;
  `label` is the script that runs when the player talks to it; `x`/`z` are tiles in the zone's map (Developer tools
  shows yours); `hideFlag` hides the object while that flag is set; `movementType` is the decomp's movement type
  (0 stands still, 14–17 look up, down, left, right; 2 looks around; 3 wanders within `range`).
- Paths address a record's fields (`/events/objects/-` appends to the list, `/name` replaces a field). The demo mod
  (`packs/demo-mod/patches.json`) also patches species records: a starter's name and slot.

## Scripts in TypeScript

A mod's scripts are TypeScript modules in `scripts/`, each exporting its labels. `opensinnoh build` (and `dev`, `pack`)
compiles them to `scripts.ir`, which is what the game runs; the TypeScript never runs in the game. The builder and
its full reference are in [packages/script/README.md](../packages/script/README.md). The new mod's script:

```ts
import { label, text } from '@opensinnoh/script';

export default [
  label('my-mod:Greeter', (s) => {
    s.lockAll();
    s.facePlayer();
    s.message(text('my-mod:Text_Hello'));
    s.waitButton();
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),
];
```

- Every script op is a method on `s`, named from the decompilation's command (`ScrCmd_LockAll` is `lock_all` in the
  IR and `s.lockAll()` here), with typed operands: your editor completes them and flags a wrong kind. The builder
  checks the same when it builds, and that every label ends (`s.end()`, `s.goTo(...)` or `s.return()`).
- Refs: `text(id)`, `flag(id)`, `variable(id)`, `movement(id)`, `encounter(id)`, `weather(id)`, `label(id)`; `map(id)`,
  `species(id)`, `item(id)`, `trainer(id)`, `sequence(id)` and `mart(id)` in the operands that name such a record (`warp`,
  the bag ops, `give_pokemon`, `play_cry`, the battles, `play_music`, `poke_mart_specialties`: the list is `REF_OPERANDS` in `packages/vm/src/ref-operands.ts`).
  Elsewhere an operand takes a number or a var.
- Branches: `s.if(cond, then, otherwise?)` and `s.switch(var, { 0: ..., 1: ... }, otherwise?)`, on a flag,
  `eq`/`ne`/`lt`/`le`/`gt`/`ge(var, value)` or `not(...)`.
- Helpers are plain functions. Put shared ones in a subfolder (`scripts/lib/`): only `scripts/*.ts` are compiled as
  label modules.

The Fogbound Valley's elder reads the quest var to pick his lines (from `packs/fogbound-valley/scripts/route210.ts`):

```ts
label('fogbound-valley:Route210North_Elder', (s) => {
  s.playSe(SE_SELECT);
  s.lockAll();
  s.facePlayer();
  s.if(lt(CELESTIC, 2), (s) => {
    say(s, t('Text_ElderNotYet'));
    s.releaseAll();
    s.end();
  });
  s.switch(QUEST, {
    0: (s) => {
      line(s, t('Text_ElderLegend'));
      s.message(t('Text_ElderAsk'));
    },
    // ...
  });
  // ...
}),
```

`t`, `say`, `line` and the constants are a few lines in `scripts/lib/common.ts`. A good way to learn an op is to
find a ROM script that does what you want (eject it, below) and read how it is used.

## Changing the game's scripts

A label of the mod with the id of a base game label replaces it: every event that runs that label runs yours. `check`
lists these as `overrides`, and `pack` warns about them: a replaced label is often an ejected ROM script, which you
may not share ([ROM content](#rom-content-what-you-may-never-share)).

To start from the game's own script, **eject** it into your mod:

```sh
pnpm opensinnoh eject platinum:TwinleafTown_Guitarist --pack mods/my-mod
```

This writes `mods/my-mod/scripts/TwinleafTown_Guitarist.ts`: the label and its inner blocks (the labels it branches
to, `platinum:TwinleafTown/off_a3` and so on) as builder calls, one per IR command. Built as it is, it overrides the
label with exactly the same script. Edit it to change what the guitarist does, or give the labels ids in your mod's
namespace and point your own objects at them to make a new script from it.

An ejected script comes from your copy of the game: it stays on your machine (eject writes it only where git ignores
it, such as `mods/`) and is never shared. Its first line says eject wrote it, and `pack` refuses a mod whose `scripts/`
holds such a file: write your own script from it (and drop that line), or move it out of `scripts/`. See [ROM content](#rom-content-what-you-may-never-share). The frontier's
own scene scripts (`fr_` ops) cannot be ejected, and neither can the few Battle Tower labels that pass a plain number
where an op takes a var.

## Engine-owned ops

Ops starting with `opensinnoh_` are the engine's own, for what mods need that the DS has no command for. Each is a
builder method:

| Op | Builder | What it does |
|---|---|---|
| `opensinnoh_static_battle encounter(...)` | `s.opensinnohStaticBattle(encounter(id))` | Starts a `staticEncounters` record's battle; `get_battle_result` and `check_won_battle` read its result |
| `opensinnoh_set_var_from_record var(...), <ref>` | `s.opensinnohSetVarFromRecord(v, item(id))` | Sets a var to a zone's, species', item's or trainer's number in the base game, for the ROM's common scripts that read a number from a var (giving an item with `CommonScript_AddItemQuantityNoLineFeed`). A mod's own records have no such number: this fails for them |
| `opensinnoh_party_follower_movement movement(...)` | `s.opensinnohPartyFollowerMovement(movement(id))` | The following Pokémon, when one is out, plays a movement that keeps it on its tile (a turn, an emote). Never waited for, so the script plays the same with or without a follower |
| `opensinnoh_give_poketch_app poketchApp(...)` | `s.opensinnohGivePoketchApp(poketchApp(id))` | Gives the player one of your Pokétch apps (see [Pokétch apps](#pokétch-apps-and-camera-regions)); giving it twice does nothing |
| `opensinnoh_take_poketch_app poketchApp(...)` | `s.opensinnohTakePoketchApp(poketchApp(id))` | Takes it back, with its saved state |
| `opensinnoh_set_weather weather(...)` | `s.opensinnohSetWeather(weather(id))` | Changes the weather at once, with its light, fog and sky, until the player goes to another map ([Weather](#music-windows-weather-and-the-start)) |
| `opensinnoh_run_label label(...)` | `s.opensinnohRunLabel(label(id))` | Runs a label to its end at once, as a map's load script runs (it must not wait), then goes on: the Johto expansion runs HeartGold's new game script this way |

The Fogbound Valley gives its reward through the ROM's item script:

```ts
s.opensinnohSetVarFromRecord(pv('VAR_0x8004'), DRACO_PLATE); // item('platinum:ITEM_DRACO_PLATE')
s.setVarFromValue(pv('VAR_0x8005'), 1);
s.callCommonScript(label('platinum:CommonScript_AddItemQuantityNoLineFeed'));
```

## Music, windows, weather and the start

Records name the game's music, weathers and windows by id. These examples make some of your own and change others.

**Music** is a `sequences` record: the notes in a file of the DS's own format (SSEQ), a `soundBanks` record with the
instruments and, for sampled sounds, a `waveArchives` record. Your notes may play on the game's instruments:

```json title="data.json" add
{
  "sequences": [
    { "id": "my-mod:SEQ_CLUB", "data": "my-mod:sound/club.sseq", "bank": "platinum:BANK_BGM_FIELD", "volume": 100,
      "channelPriority": 30, "playerPriority": 64, "player": "platinum:PLAYER_FIELD", "frames": null }
  ]
}
```

`frames` is `null` for music that loops. The file is written by code: `Seq` in `packages/audio/src/writer.ts` makes one, and
`tools/demo/music.ts` composes a whole pack's music and instruments with it (`packs/demo`). There is no MIDI converter. Name
the sequence in a zone's `music` or a static encounter's, or play it from a script: `s.playMusic(sequence('my-mod:SEQ_CLUB'))`,
until `s.playDefaultMusic()` brings the map's own back or the player goes to another map. `s.playFanfare` and `s.playSe` take a
`sequence(...)` too, on `platinum:PLAYER_ME` and `platinum:PLAYER_SE_1` to `_4`, with `frames` their length
(192 to a second; `measureSequence` in `packages/audio` counts them). `check` says when one cannot play what a script names.

**Windows and the font.** The boxes are `ui2d` records, one picture each: `platinum:ui2d/windows/standard_field` (menus) and
`…/message_box_00` to `_19` (the frames in the game's Options). A patch gives one your picture, of the same size. The font is
`platinum:FONT_MESSAGE` (`fonts`): a picture of equal cells, the `chars` in them, and the width of each. The player's first
money is in `newGame`, with the place and the names the game starts with:

```json title="patches.json" add
[
  { "registry": "ui2d", "id": "platinum:ui2d/windows/standard_field",
    "operations": [{ "op": "replace", "path": "/atlas", "value": "my-mod:ui/window.png" }] },
  { "registry": "newGame", "id": "platinum:NEW_GAME",
    "operations": [{ "op": "replace", "path": "/money", "value": 5000 }] }
]
```

**Weather** is a `weathers` record, named by a zone's `weather`. `layer` is a picture of 256×256 that repeats over the whole
view: `alpha` is how strong it is, `scroll` how far it moves in a tick, and `"under": true` puts it behind the land, as the
sky where the map ends. `fog` gets thicker with the distance (`densities`, 32 steps from 0 to 127). The Fogbound Valley's mist
has both. `light` is a `lights` record that lights the map instead of the area's while the weather lasts.

- **By script**: `s.opensinnohSetWeather(weather('my-mod:WEATHER_HAZE'))` changes the weather of the map the player is on, at
  once, with its light and sky. It lasts until the player goes to another map and is saved with the game. Called in the map's
  `onTransition` script, it is the weather the map opens with: test a flag there to keep a storm until the quest is done.
- **By the clock**: a weather with a `schedule` says which weather it is until each time of day, in seconds since midnight; the
  last one ends at 86400. It changes under a player who stands there, and has no layer, fog or light of its own. A `lights`
  record can have a `schedule` too, for light alone.

**Levels** can rise with the badges, by one `levelRules` record:

```json title="data.json" add
{
  "weathers": [
    { "id": "my-mod:WEATHER_HAZE", "name": "HAZE", "layer": { "image": "platinum:weather/bg6.png", "scroll": [1, 0], "alpha": 0.3 } },
    { "id": "my-mod:WEATHER_HAZY_MORNINGS", "name": "HAZY_MORNINGS", "schedule": [
      { "until": 18000, "weather": "platinum:OVERWORLD_WEATHER_CLEAR" },
      { "until": 36000, "weather": "my-mod:WEATHER_HAZE" },
      { "until": 86400, "weather": "platinum:OVERWORLD_WEATHER_CLEAR" }
    ] }
  ],
  "levelRules": [
    { "id": "my-mod:LEVELS", "ns": "platinum", "badges": ["platinum:BADGE_ID_COAL", "platinum:BADGE_ID_FOREST"],
      "bands": [10, 20, 30], "wildBelow": 3 }
  ]
}
```

- `ns` is whose trainers and wild Pokémon rise: `platinum`, or your mod's id. There can be one record for each.
- `bands` is the level of a trainer's best Pokémon with no badge, one, two and so on; wild Pokémon are `wildBelow` under it.
  The others of a trainer keep their distance to the best. Who is stronger already stays so.
- `above` lifts single trainers (a Gym Leader) over the band, and `swaps` gives a trainer another's party. The `johto` pack
  uses both.

## Static encounters

A scripted wild battle with set values is a `staticEncounters` record: `species` and `level`, and optionally `form`,
`moves` (one to four), `heldItem`, `ivs`, `shiny`, `legendary` (the legendary battle intro) and `music` (a sequence to
play instead of the battle music for the species). The Fogbound Valley's Dragonite:

```json
{
  "id": "fogbound-valley:DRAGONITE",
  "species": "platinum:SPECIES_DRAGONITE",
  "level": 50,
  "moves": ["platinum:MOVE_DRAGON_RUSH", "platinum:MOVE_AQUA_TAIL", "platinum:MOVE_THUNDER_PUNCH", "platinum:MOVE_ROOST"],
  "heldItem": "platinum:ITEM_LUM_BERRY",
  "legendary": true,
  "music": "platinum:SEQ_BA_SECRET2"
}
```

The script starts it and reads the result as the ROM's scripts do (`scripts/mere.ts`):

```ts
label('fogbound-valley:Dragonite_Battle', (s) => {
  s.opensinnohStaticBattle(DRAGONITE_ENCOUNTER);
  s.getBattleResult(RESULT);
  s.if(eq(RESULT, BATTLE.LOST), (s) => blackOut(s));
  // ... fled: it waits; won or caught: hide it for good
  s.removeObject(DRAGONITE_OBJECT);
  s.setFlag(HIDE_DRAGONITE);
  // ...
}),
```

Showing up only once is the script's job: set the object's `hideFlag` after a catch or a win.

## Items that run a script

An `items` record with a `useLabel` runs that script when the player uses it in the field: USE in the bag (which closes
first), or Y when it is registered (`canRegister`). `fieldUse` must be 0, since the script takes the place of a use of the
game's.

```json
{ "id": "my-mod:ITEM_BELL", "name": "Bell", ..., "pocket": "key_items", "preventToss": true, "canRegister": true,
  "fieldUse": 0, "useLabel": "my-mod:Bell_Use" }
```

- The script is an ordinary one, with no object talked to: start with `s.lockAll()`, end with `s.releaseAll()`.
- `"useConsumes": true` takes one from the bag as the script starts, whatever the script then does. Without it the item
  stays; a script that takes it only sometimes does so itself (`s.removeItem`).
- The game refuses the use, in its own words, while the player surfs or rides the Bicycle and while somebody walks with
  them, so your script always finds the player alone and on foot. Other places are the script's to check. There is no bag
  and no Y in the Underground, and in a battle only the battle fields (`battlePocket`, `battleUse`) count.
- The last one gone, the item is off Y. A save with the item in the bag needs the mod ([Mods and saves](#mods-and-saves)).

## Scripts that run by themselves

A `moments` record runs one of your scripts at a moment of the field: `on` is `"step"` (the player took a step), `"caught"` (a
Pokémon was caught) or `"battle-end"` (a battle ended). A club that counts catches, speaks at the third, and pays for every
battle won, in `data.json`:

```json
"moments": [
  { "id": "my-mod:MOMENT_CAUGHT", "on": "caught", "label": "my-mod:Club_Caught" },
  { "id": "my-mod:MOMENT_BATTLE", "on": "battle-end", "label": "my-mod:Club_BattleEnd" }
],
"vars": [{ "id": "my-mod:VAR_CAUGHT", "initial": 0, "scope": "saved" }],
"texts": [{ "id": "my-mod:Text_Third", "text": "The Catch Club:\nthat makes three!" }]
```

and in `scripts/club.ts`:

```ts
import { eq, label, text, variable } from '@opensinnoh/script';

const CAUGHT = variable('my-mod:VAR_CAUGHT');
const RESULT = variable('platinum:VAR_0x8000');

export default [
  label('my-mod:Club_Caught', (s) => {
    s.addVar(CAUGHT, 1);
    s.if(eq(CAUGHT, 3), (s) => {
      s.lockAll();
      s.message(text('my-mod:Text_Third'));
      s.waitButton();
      s.closeMessage();
      s.releaseAll();
    });
    s.end();
  }),
  label('my-mod:Club_BattleEnd', (s) => {
    s.if(eq(RESULT, 1), (s) => s.giveMoney(100));
    s.end();
  }),
];
```

The script finds what happened in temp vars. Copy what you want to keep: they are gone when the script ends, and other ops
use them too.

| `on` | `platinum:VAR_0x8000` | `platinum:VAR_0x8001` | `platinum:VAR_0x8002` |
|---|---|---|---|
| `caught` | the species' number | where it went: 0 the party (its last place), 1 to 18 the PC box | |
| `battle-end` | 1 won, 2 lost, 3 draw, 4 caught, 5 the player fled, 6 the foe fled | the (first) wild Pokémon's species number, 0 against a trainer | the (first) trainer's number, 0 in the wild |

A species or trainer of a mod has no number: it reads 0.

- **`"when": { "var": "my-mod:VAR_ON", "equals": 1 }`** runs the script only while that saved var has that value as the moment
  happens. A `step` moment must have one, and its script should change the var: the script takes the place of the wild
  encounter on that step, so one at every step would leave no wild Pokémon.
- **When it runs.** After a battle: once the battle's own script, the evolutions and the game's scenes that follow are done. A
  catch comes before the end of its battle. On a step, when the game has a script of its own there (an egg hatches, the Repel
  wears off, a scene starts), yours is skipped. Steps the player does not take (ice, a scene) do not count.
- **Scripts of several mods** run one after the other, in load order. The player cannot move or save until all are done.
- **It is an ordinary field script**: it may talk, give, warp or battle. Start with `s.lockAll()` when it takes time. It may
  find the player surfing or on the Bicycle. A battle it starts brings no moments.
- **None** after a blackout, for gifts, trades and eggs, for the catching lesson, in the Battle Frontier, or for steps in the
  Underground.

## Battle arenas

A zone's `battleBackground` names the arena of its battles. Yours can have any name: `day`, `twilight` and `night` are
pictures, `terrain` its platforms (a `battleTerrains` record, yours or the game's).

```json
"battleBackgrounds": [{ "id": "my-mod:BACKGROUND_STARS", "terrain": "platinum:TERRAIN_BUILDING", "day": ..., "twilight": ..., "night": ... }]
```

- With `terrain` every battle there is on those platforms. Without it the game picks its own by the tile the player stands
  on (tall grass, sand, snow, a cave floor), and the plain ones elsewhere. Surfing and fishing keep the game's water.
- Some rules ask where a battle is (Dusk Balls in a cave, Nature Power, Secret Power, Camouflage) and go by the platforms'
  name: `my-mod:TERRAIN_CAVE` counts as a cave, a name the game does not know as a building.

## A map of your own

A zone is data: a `matrices` record (a grid of chunks: the map's pieces of geometry and collision) and a `zones` record
(area, camera, music, weather, events and map scripts). A mod can build one from whole ROM chunks by id, with its own
events. The Fogbound Valley's glade borrows one chunk of the ROM's Fullmoon Island:

```json
"matrices": [{ "id": "fogbound-valley:MATRIX_VALLEY", "width": 1, "height": 1, "chunks": ["platinum:chunk/444"] }],
"zones": [{
  "id": "fogbound-valley:FOGBOUND_VALLEY",
  "name": "Fogbound Valley",
  "matrix": "fogbound-valley:MATRIX_VALLEY",
  "area": "platinum:area/54",
  "camera": "platinum:CAMERA_TYPE_ZOOMED_IN",
  "weather": "platinum:OVERWORLD_WEATHER_FOG",
  "music": { "day": "platinum:SEQ_CITY04_D", "night": "platinum:SEQ_CITY04_N" },
  "altMusic": { "flag": "fogbound-valley:FLAG_VALLEY_CALM", "music": "platinum:SEQ_D_LAKE" },
  "mapScripts": { "onTransition": "fogbound-valley:FogboundValley_OnTransition", "onFrame": [] },
  "events": { "objects": [], "warps": [], "coords": [], "bgs": [] },
  ...
}]
```

(shortened: see `packs/fogbound-valley/data.json` for every field). The area must be the one the chunks were made
for (their light and textures). `altMusic` plays other music while a flag is set: the glade turns calm after the
quest.

- **Bigger maps** take several chunks. Take them as the ROM lays them out, so their edges meet: the Fogwood is a 2×2
  corner of a ROM forest, and the Mistward Path is one route chunk with the mountain filler chunks the ROM puts around
  it, with their `altitudes` (a chunk's height, per cell). Chunks that were never neighbours leave gaps or cliffs
  where they meet. Coordinates count across the whole matrix: the chunk in the middle of a 3×3 starts at tile 32.
- **Another look by the story or the hour**: a matrix's `variants` are copies of it that a map opens with while their `when`
  holds: a var (`{ "var": "my-mod:VAR_LAMPS", "value": 3, "equals": true }`) or a part of the day
  (`{ "from": 72000, "until": 14400 }`, from 20:00 to 04:00). It is chosen when the map opens, so keep the ground of a variant by
  the hour the same (`check` warns when it is not) and change only what is drawn: Aurora Isle's houses light up at night.
- **In and out** are scripts. `s.warp(map('fogbound-valley:MISTWARD_PATH'), 0, 59, 48, 2)` from the elder (the last
  operand is the facing: 0 up, 1 down, 2 left, 3 right), and between areas `coords` events on a map var that is always
  0, each running a script that warps. A warp fades the screen out and in by itself; under a screen the script has
  already faded out it leaves fading in to the script. It names a mod's zone by ref, since a mod's zone has no number. A script
  decides where an exit leads: the Fogwood's paths go deeper only in the right order (`scripts/woods.ts`).
- **Wild Pokémon**: an `encounters` record (12 `land` slots, 5 `surf`, the rods; `variants: {}`), named by the zone's
  `encounters`. Land encounters happen on grass and cave floor tiles, as in the ROM.
- **Trainers** of a mod spot the player as the game's own do: an object with `trainerType` 1 (it looks along its
  facing; 2 looks all four ways), its sight in tiles in `data[0]` and `trainer: { "id": ..., "battler": 0 }`. A base
  game's trainer keeps its defeated flag by number, which a mod's trainer has none of, so its `trainers` record names
  `defeatedFlag` (a flag of the mod) and `approach`, the script that runs when it spots the player. That script starts
  the "!" and the walk up with `s.startApproachingTrainerTask(0)`, waits for `s.checkIsApproachingTrainerTaskDone`,
  battles and sets the flag; trainer sight skips the trainer from then on. `trainerSpots` in `scripts/lib/common.ts`
  writes it, and `trainerTalk` the script for talking to it. A mod's trainer approaches alone (never as one of two
  singles), and the Vs. Seeker leaves it out. `check` names a trainer object that looks for the player without an
  `approach`. The Fogbound Valley's Ace Trainer:

  ```json
  "trainers": [{ "id": "fogbound-valley:TRAINER_ACE_TRAINER_MAEVE", ...,
                 "defeatedFlag": "fogbound-valley:FLAG_BEAT_ACE", "approach": "fogbound-valley:MistwardPath_AceSpots" }]
  ```

  ```json
  { "localId": 3, "sprite": "platinum:OBJ_EVENT_GFX_ACE_TRAINER_F", "movementType": 16, "trainerType": 1,
    "trainer": { "id": "fogbound-valley:TRAINER_ACE_TRAINER_MAEVE", "battler": 0 }, "label": "fogbound-valley:MistwardPath_Ace",
    "facing": "left", "data": [5, 0, 0], "range": { "x": 0, "z": 0 }, "x": 58, "z": 53, "y": 0 }
  ```
- **Fog** (`weather` `platinum:OVERWORLD_WEATHER_FOG`) is drawn by depth, as on the DS, and is made for the default
  camera: a closer camera (`CAMERA_TYPE_ZOOMED_IN`, a camera region) sees little of it. `"fogCamera":
  "platinum:CAMERA_TYPE_DEFAULT"` on the zone draws it as that camera has it, whatever camera is in use; past the map
  is then fog, not black. The Fogwood, the glade and the Echo Hollow use it.
- **A small map** whose edges are a void (a single cave chunk) can keep the view on it: `"cameraBounds": { "x": 0,
  "z": 0, "width": 22, "height": 22 }` (tiles) moves the camera so the ground it shows stays inside, centred where the
  map is narrower than the screen; on a taller screen its near (south) edge stays inside. The Echo Hollow keeps to its
  room this way. Only the view changes.

### Flying

A movement step's `altitude` lifts the object off the ground: world units above the height it took off from, reached by
the end of the step (all its `count`) and moved to evenly from where the step starts. It stays there, flying level over
whatever is below, until a step brings it back to 0. Only the drawing changes: its tile, height and collision stay on
the ground, and its shadow stays on the ground below it. The Fogbound Valley's Dragonite in from the west high up, low
over the glade's pond, away north climbing:

```json
{ "id": "fogbound-valley:MV_FlyBy", "steps": [
  { "op": "face_east", "count": 1, "altitude": 128 },
  { "op": "walk_fast_east", "count": 8, "altitude": 56 },
  { "op": "walk_fast_east", "count": 4 },
  { "op": "walk_fast_north", "count": 10, "altitude": 192 }
] }
```

A tile is 16 units. The DS camera looks down at the field, so a flier is drawn higher up the screen the higher it is:
an object north of the player at 112 starts above the top of the view, which is how Mistmere's Dragonite comes down
out of the mist (`face_south` at 112 in the flash, then `walk_on_spot_slow_south` ×4 to 0).

## Mods and saves

Players turn mods on and off on a running game, so a mod has to be safe to add to a save and, where possible, to
remove:

- **Adding a mod** to a save always works. Its flags and vars start at their `initial` values, unless the save kept them
  from before (below).
- **Your people are there at once** when the player stands on their map as your mod goes on or gets a new version. A loaded
  save does not run the map's `onTransition` script, so the game runs it on a copy and takes only your people's hide flags
  from it. What else the script does comes with the next arrival.
- **A new version** within the same major keeps the save. What the new version no longer has is dropped: its flags and vars (a renamed flag starts again from its `initial` value), the saved places of objects
  whose event is gone, and its Pokétch apps with their state; the player is told how much before the update goes in. Its apps that were turned off run again. A save that
  stands in or holds something the new version lacks (one of its zones, a Pokémon or item of it) keeps the old
  version, and Options says where. So keep ids stable. A new major version is refused for a save made with the old one.
- **Removing a mod** works when nothing in the save refers to it: the player is not in one of its zones, and no
  Pokémon, item or other part of the save names one of its records. Otherwise Options says where the save still uses
  the mod, and it stays on.
- **On again, the player goes on where they were.** The save puts away what a mod that is off kept: its flags and vars,
  the names it gave, its Pokétch apps with their state. It is back when the mod is on again, at any version of the same
  major. A daily flag is back only on the same day, flags and vars of the scopes `map` and `temp` are not. So write your
  scripts to stand a gap: the player may have gone on in the base game meanwhile. The save keeps this for the last 8 mods
  that were turned off, and 256 KB in all; past that, the mod off the longest loses its part.
- **The player is asked first** whenever something of a mod would go: at CONTINUE too, when a mod has a version that
  lacks what the save has. The save from before the change is kept as EARLIER SAVE under Options › Data (one copy for each adventure: the last
  save that another took the place of), and putting it back turns its mods on again.
- **A mod that stops the game** (a script that throws, a picture that does not load) is named on the crash screen when
  the error holds one of its ids, with "Start without mods" beside it; mods can be turned off at the title as well.
- The base game must be the same as when the save was made.
- **An update goes in while your mod is on**: the player installs the new .zip over it. When the game cannot start with
  the new version, the old one is put back.

### Beside other mods

Mods load in the order the player has them in Options › Data (`loadAfter` comes first), and the later one wins. The
player reads there what two mods both change ("1 map, 2 texts") and can move one. To get along with others:

- Patch the one field you change and leave the rest of the record alone. Replacing a whole zone takes out what an earlier
  mod put there.
- A patch by place in a list (`/learnset/3`) edits whatever stands there after an earlier mod's patch. Put a `test`
  operation before it: your mod is then left off, with the reason, instead of changing the wrong entry.
- Give an object you add a `localId` that others are unlikely to use (`opensinnoh new` picks one): two mods that add one
  with the same number to a zone cannot be on together.

So prefer flags and vars over items and Pokémon of your own when you can, and give anything a player may keep a
reason to exist after the mod is gone.

- **After an update of the game** the mods that are on are checked again, and the player is told which may no longer work.

## What stays the same

Within mod API 1.x, a mod that works goes on working in later versions of OpenSinnoh. These stay as they are:

- the ids of the base game's records, labels and files, or an old id goes on meaning the same;
- the script commands and what they do;
- the fields of records: new ones are optional.

A new 1.x version adds something (1.1.0: a move's `animation`; 1.2.0: weather by script and by the clock, a mod's own music and
shop in its scripts, daily flags, what a mod kept coming back with it; 1.3.0: `opens` in `pack.json`). When you use it, ask for that version in `engine`, so that an
older OpenSinnoh refuses the mod in plain words. Two mods made for 1.0.0 are kept as they were and tested with every change.

These may change, so do not build on them:

- the labels inside the game's scripts (`platinum:TwinleafTown/off_a3`): replace the whole script by its name;
- places in a list (`/events/objects/3`): put a `test` operation first, or add to the end;
- files in the import that no record names, and everything in the checkout's code but `@opensinnoh/script`.

## Assets, models and characters

A mod's own files are named from its records as `<mod-id>:<path>` and packed with it. `pack` takes the files your
records name, and the buffers and images their glTF models name, and nothing else.

- **Replacing a model.** A `models` record is `{ "id", "gltf": "<mod-id>:models/x.gltf" }` (glTF 2.0 as `.gltf`, not
  `.glb`, with PNG textures). Patch a base model's `gltf` to your file, or add your own model.
- **A 3D character in place of a billboard.** A `sprites` record can be a model sprite:
  `{ "id": "fixture:SPRITE_HELPER", "model": "my-mod:MODEL_CHARACTER", "turns": true, "clips": { "stand": "stand", "walk": "walk" } }`.
  `turns` turns the model (front at +Z) to the person's facing; `clips` names the glTF animations played standing and
  walking, in step with the walk cycle. The record above replaces the fixture's helper; `tests/fixtures/mod.ts` makes
  such a mod.
- **Your own 2D sprites** are billboard records with an `atlas` PNG of your own (`"atlas": "my-mod:sprites/x.png"`, with
  `frameSize`, `frameCount` and the `stand-<dir>`/`walk-<dir>` animations: see `BillboardSprite` in
  `packages/contracts/src/records.ts`).
- **A Pokémon in the field that Platinum has no sprite for** is a species sprite: it uses the follower sprites of the
  HGSS asset pack when the player imported it, else a fallback sprite of the base game. No mod ships Nintendo's art
  (to require the asset pack and use its sprites by id, see [Asset packs](#asset-packs)):
  ```json
  { "id": "fogbound-valley:SPRITE_DRAGONITE", "species": "platinum:SPECIES_DRAGONITE", "fallback": "platinum:OBJ_EVENT_GFX_INVISIBLE" }
  ```
- **Lamps and windows.** With the Subtle and Cinematic looks, a lamp or a lit window lights the ground, walls and people
  around it at night. A material of your model says that it is one in its `extras`:
  `"extras": { "lantern": { "glow": "lamp" } }`, or `"window"`, which shines warm to the side it faces. A lamp shines in the
  colour of its texture's bright texels, and only those glow. It works for land, props and model sprites, so a script can
  light a lamp by adding an object; the object should stand still. In a cave, or a map whose light has no `schedule` (always
  night, say), it shines at every hour; indoors never. Leave it out for a dark window. The DS look is unchanged.
  Cinematic also makes caves dark around the player (`mapType: "cave"` with a cave battle background): there a material with
  `crystal` in its name shines blue by itself.
  A weather of yours with particles in clear air (glittering ice) says `"fair": true` to keep the sun's shadows.
- The base game's art, sound and models are used by id (`platinum:OBJ_EVENT_GFX_YOUNGSTER`, `platinum:chunk/444`),
  never copied into a mod.

## Asset packs

An asset pack is an add-on: art (and later more) the player imports from a ROM of their own, beside the base game, that
any mod may use. A mod never ships it, so it holds no Nintendo content. There is one today:

- **`hgss`, the HeartGold asset pack** (version 1.1.0). Players add it on the ROM page or in Options › Data › HeartGold
  ROM, from their own HeartGold ROM. It holds every Pokémon's following sprite set: `hgss:SPRITE_FOLLOWER_<SPECIES>`
  (`hgss:SPRITE_FOLLOWER_DRAGONITE`), with `_FORM_<n>` for a form (`hgss:SPRITE_FOLLOWER_ROTOM_FORM_1`), `_FEMALE` for a
  female set (`hgss:SPRITE_FOLLOWER_PIKACHU_FEMALE`) and `_SHINY` after any of them; the follower records
  `hgss:FOLLOWER_<SPECIES>…` that tie them to the species; and Ethan's and Lyra's sprites (`hgss:SPRITE_PLAYER_ETHAN`,
  `…_LYRA`, `…_ETHAN_BIKE`, `…_LYRA_BIKE`; their other poses under the decomp's names, `hgss:SPRITE_SWIMHERO`). Since 1.1.0 it also holds Johto (docs/research/johto-expansion.md):
  Johto's zones by the decomp's map names (`hgss:MAP_NEW_BARK`), their scripts (`hgss:scr_seq_T20_000`), texts, flags
  and vars (`hgss:FLAG_*`, `hgss:VAR_*`), trainers (`hgss:TRAINER_YOUNGSTER_JOEY`), encounters and marts, the
  HGSS-only items (`hgss:ITEM_RED_APRICORN`), the sound archive (`hgss:SEQ_GS_*`). Its species, moves and shared items
  are Platinum's. HeartGold's scripts run with HeartGold's rules (a mod's label in a Johto zone too). The bundled
  `johto` expansion (packs/johto) is the example of a mod on it: the boat from Canalave, patches into `hgss:` zones,
  a `levelRules` record.

### Mods that need an add-on

List the asset pack in `dependencies` with a version range, as you do the base game:

```json
"dependencies": { "platinum": "^0.1.0", "hgss": "^1.0.0" }
```

Then name its records by id, as you name the base game's: an object's sprite can be `hgss:SPRITE_FOLLOWER_DRAGONITE`.
A minor version of the asset pack only adds records; a new major one may change them, so `^1.0.0` is the range to use.

- **For players**, a mod that needs an add-on still installs without it (they can add it later), but it stays off: its
  DATA row is muted and says which add-on it needs and where to add it, and turning it on is refused with the same
  reason. When the add-on is added, the mod is checked against it as it is turned on. A mod that was on when the add-on
  went (removed in Options, or replaced by an update that asks for the ROM again) is turned off when the game opens,
  with a notice in the main menu, and CONTINUE asks before the save loses anything of either.
- **Saves** record the asset pack since 1.1.0 (it holds places, Pokémon and items now), as they record a mod: a save
  made without it loads with it, and one loads without it while nothing in it is the add-on's.
- **A mod that takes the player to the add-on's places** (`hgss:MAP_NEW_BARK`) says so with `"opens": "hgss"`. The add-on
  stays when such a mod is turned off, so its places would still open, without your way back. With `opens` a save that stands
  there keeps the mod on, and does not open while no mod that opens them is on; one back in the base game loses only what
  leads there (the last Pokémon Center, a lift).
- **For the commands**, import it once next to the base game: `pnpm opensinnoh import <heartgold.nds> --output
  .opensinnoh-cache/hgss`. Without it `check`, `pack`, `dev` and `test` stop and say so.
- A **species sprite** (above) needs no dependency: it draws the asset pack's sprite when the player has it and its
  fallback when not. Depend on the asset pack when your mod should not run without its art.

A pack is an add-on when its `pack.json` says `"addon": true` (and it has no `base`). A mod may depend only on its base
game and add-ons.

## Pokétch apps and camera regions

**A Pokétch app** is a `poketchApps` record and a JavaScript module of the mod. Apps come after the 25 base apps, in
the order of your records; the player switches to them with the Pokétch's side button.

```json
"poketchApps": [{ "id": "my-mod:APP_TALLY", "name": "Tally", "code": "my-mod:poketch/tally.js",
                  "zones": ["platinum:MAP_HEADER_ROUTE_210_NORTH"], "unlockFlag": "my-mod:FLAG_TALLY_ON" }]
```

- `zones` (optional): the app shows only there; `unlockFlag` (optional): only while that flag is set. Elsewhere the
  side button skips it, and if it is on the screen the Pokétch moves on to the next app.
- Give and take it in a script: `s.opensinnohGivePoketchApp(poketchApp('my-mod:APP_TALLY'))` and
  `s.opensinnohTakePoketchApp(…)`. Taking it drops its saved state.
- The module exports three functions. State is plain JSON that the game keeps and saves, never variables of the module:
  - `init() → state`
  - `step(state, input) → state`, once a tick while it is the app on the screen
  - `view(state) → drawable`
- `input` (`PoketchModInput` in `packages/contracts/src/poketch.ts`) holds the LCD touch (`touch`, `tapped`), the clock,
  the step count, the party's species and HP, the player's zone and tile, your mod's own flags and vars, and the
  current zone's objects that your mod added. It holds nothing else of the game.
- The drawable (`PoketchModView`) holds `text`, a `bitmap` (one hex digit per pixel, an LCD palette index: 1 ink,
  8 dark, 15 light, 4 the lightest), `fill`, `targets` (where a keyboard or pad pointer can tap), `info`, and sprites
  and blits from the base `poketch/…` sheets or the `ui2d` sheets the record lists in `sheets`. The Pokétch recolours
  everything to the player's screen colour.
- The sandbox has no `Date`, no `Math.random` and no timers. Keep a seed in your state if you need chance.
- Your code runs only on the game's tick: `view` runs after a `step` changed the state, never while a frame is drawn.
  Every new game and loaded save starts the module afresh, so module variables never carry over: keep everything in
  the state.
- Limits per call: a budget of about 250,000 loop iterations (an endless loop runs out of it), 1 MB of memory for the
  app, and a state of at most 64 kB of JSON, nested at most 64 deep. In the browser a call that runs past half a second
  (a built-in function on a huge string, which the budget cannot see) is stopped too.
- A throw, a limit, or a `view` that is not a drawable turns the app off, and the player is told why. The game itself
  goes on. The app stays off in that save (a replay and a reload see the same) until a new version of your mod is
  installed. A call the browser stopped for time turns it off only until OpenSinnoh is opened again: that depends on
  the machine, so it is kept out of the save.
- An app that is slow all the time is turned off until OpenSinnoh is opened again too: one that takes over a quarter of
  the game's time (about 8 ms of every 33 ms tick) for five seconds in a row. A few slow ticks, a phone that hitches or
  a tab that wakes up do not count. `opensinnoh test` and replays measure no time.
- A mod has at most 16 apps: each runs in a Worker of its own from the start of the game.
- Write the app in TypeScript in `poketch/<app>.ts`, as one module with type imports only.
  `packs/fogbound-valley/poketch/compass.ts` is the Mist Compass, whose needle points at what the quest needs next, and
  `packs/demo-mod/poketch/tally.ts` is a small one. `opensinnoh build` writes the `.js` beside each `.ts` (the record's
  `code` names it), `dev` does on every save, and `pack` builds it and ships the `.js`: installing a mod keeps the
  `.js` files its apps name and leaves out other code. `opensinnoh test` runs your apps in its replays.

**Camera regions** are a zone field, `cameraRegions`. Each one is a tile rectangle, in the same coordinates as
objects' `x`/`z`, with its own camera.
- While the player stands in a region, the camera blends to that region's `camera` over `blend` ticks (30 ticks is
  1 s). It blends back when the player leaves. The first region that holds the player wins. For a player who asked for
  reduced motion the view cuts instead, so do not count on the blend to show something.
- `camera` is a `cameras` record, which can be your own.
- Regions change only the view: scripts, saves and replays never see them.
- Use the same projection as the zone's own camera (`check` reports another). Check tall phone screens too, so the empty space beyond your map
  stays out of view.

```json
"cameras": [{ "id": "my-mod:CAMERA_SHRINE", "distance": 400, "angle": [-48, 25, 0], "projection": "perspective", "fovY": 20, "near": 150, "far": 900 }],
"cameraRegions": [{ "x": 10, "z": 14, "width": 2, "height": 2, "camera": "my-mod:CAMERA_SHRINE", "blend": 24 }]
```

## Limits

What a player can install. `opensinnoh check` and `pack` apply the same limits from the same code
(`packages/game/src/mod-files.ts`), so you hear of a problem before a player does, with the file's name.

| What | Limit |
|---|---|
| The whole mod, unpacked | 256 MB and 10,000 files (`.git`, `.DS_Store` and other dotfiles in a picked folder do not count) |
| `name`, `author` | 40 characters each; no line breaks, control or text-direction characters. Any script and emoji are fine |
| `description` | 300 characters, the same |
| A picture (a record's PNG, a model's texture) | a PNG (a model's may be a JPEG) of at most 4096×4096 pixels that decodes |
| A model | glTF 2.0 as `.gltf` with its JSON. Its buffers and textures are files of the mod or `data:` URIs, never web addresses, and as long as the model says |
| `data.json`, `patches.json` and a model's JSON | lists and objects nested at most 64 deep |
| A patch | 10,000 operations, and a record that something is copied into holds at most 2,000,000 values and characters together |
| Pokétch apps | 16 in a mod; what one may use is in [Pokétch apps](#pokétch-apps-and-camera-regions) |

Only pictures and models that a record or a model names are looked at: a screenshot in your folder may be any size (and
`pack` leaves it out). A `.zip` with a damaged file in it is refused too.

## Testing a mod

- `pnpm opensinnoh check mods/my-mod` builds the mod, loads it with its base as the game does, and checks every
  reference, every script command and the [limits](#limits). It shows the mod's own findings: those naming its namespace, or in a record or label its files add, replace or patch.
  `--all` shows the base game's too. Among its warnings:
  - a text that a script or a Trainer says and that does not fit the message box, which shows two lines. A name put in by the
    game (`{var 0}`) is measured at its widest;
  - people, signs, ways out and trigger tiles you added outside their map;
  - a `pack.json` without `base`: nobody could install it;
  - a name that is twice in the same part of a JSON file, with the lines: only the last one counts.
- `pnpm opensinnoh dev mods/my-mod` reloads the mod in the running game as you save, keeping your place; reload the
  page for a new game. An edit that does not build or load, or in which `check` finds an error, is named on the screen, and
  the game goes on as it was. Warnings are not shown there: run `check` for them.
- `pnpm opensinnoh test mods/my-mod` runs the replays in the mod's `replays/` folder headless: scripted input with
  assertions on the game state. The demo mod's are short examples (`packs/demo-mod/replays/`), and the replay
  grammar is in [contracts.md](contracts.md) (Replays). A replay to talk to the new mod's youngster:

  ```
  warp platinum:MAP_HEADER_TWINLEAF_TOWN 118 887 right
  until idle
  +1 press a
  +1 release a
  until message
  +0 assert text my-mod:Text_Hello 0
  ```

  With `--browser` they run a second and third time in the real game, on a wide and a phone screen. A line `+30 screenshot
  club` then writes a picture of each to `test-artifacts/opensinnoh/my-mod/screenshots/`. They show the game's art: keep
  them to yourself.

## Commands

Run as `pnpm opensinnoh <command>` from the checkout; `pnpm opensinnoh <command> --help` lists what it takes. `check`, `build`,
`test`, `pack` and `dev` run the mod's own TypeScript on your computer
(for a mod you did not write, see [the start of this page](#modding-opensinnoh)). A command that needs the base game finds it next to the mod,
in `packs/`, or in `.opensinnoh-cache/` (where `import` puts it); `--dependency <id>=<folder>` names another folder.

| Command | What it does |
|---|---|
| `import <rom.nds> --output .opensinnoh-cache/platinum` | Imports your Platinum for the other commands (once per checkout; refuses a folder git would commit). Given a HeartGold or SoulSilver ROM (`--output .opensinnoh-cache/hgss`), it imports the [HGSS asset pack](#asset-packs) |
| `new <mod-id> [--base platinum\|fixture] [--output <dir>]` | Makes a mod that runs as it is, in `mods/<mod-id>` by default |
| `dev <mod>...` | Serves the game with the mods and prints a link per mod with a `dev.json`; builds their scripts at start and on every save, and the game reloads the mods in place |
| `build <mod>` | Compiles `scripts/*.ts` to `scripts.ir` and the Pokétch apps' `poketch/*.ts` to `.js` |
| `check <mod> [--all] [--no-build]` | Builds the mod, loads it with its base and checks every record, reference, script command, picture and model and the [limits](#limits), and what a battle will not do; shows the mod's findings (`--all`: every one). `--no-build` checks `scripts.ir` as it is and runs nothing of the mod |
| `eject <label> --pack <mod>` | Writes a base game label as TypeScript into the mod's `scripts/` |
| `test <mod> [--browser] [--replay <file>]` | Builds the mod and runs its replays headless (`--browser`: in the game too, with screenshots) |
| `pack <mod> [--output <file.zip>]` | Builds, checks as `check` and as the game's installer do, and writes `<id>-<version>.zip` next to the mod folder; warns when the mod replaces base labels or whole records; refuses records naming a folder, scripts eject wrote, and files and scripts that are the game's own |

## ROM content: what you may never share

The base game is the player's own copy, imported from their ROM on their device. Nothing taken from it is shared: not
in a mod, not in a repository, not in a screenshot of game content posted with your mod's files.

- **Your import** (`.opensinnoh-cache/platinum`: records, scripts, models, textures, sounds) stays on your machine.
- **Ejected labels** are the game's scripts: they stay on your machine (`pack` refuses a mod that holds one as eject
  wrote it). Ship scripts you wrote; reading the game's scripts to learn how something is done is fine.
- **Extracted art, models, sound and text** of the game are never put into a mod. Name them by id instead
  (`platinum:OBJ_EVENT_GFX_OLD_MAN`, `platinum:chunk/444`, `platinum:SEQ_D_LAKE`): the player's own game supplies them.
- **What a mod may hold**: your own text, records and scripts; ids of the base game's content; your own original art,
  models and sound. The Fogbound Valley is built this way and holds nothing of the ROM.

`mods/` is git-ignored in the checkout for this reason. If you keep your mod in a repository of its own, keep ejected
scripts out of it.

`pack` compares a mod with your import: a file or a script that is the same as the game's is refused, and a long text that is
the same gets a warning. It cannot see a copy that was edited. That stays your responsibility.
