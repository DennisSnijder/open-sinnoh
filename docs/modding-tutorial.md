# Your first mod

This page takes you from an empty folder to a mod with a place of its own, a person who talks, a Trainer battle, and
then a Pokémon, a move and an item that you made. You need no knowledge of the engine. It takes about half an hour.
Every file on this page is complete, and a test builds and plays them (`tests/integration/modding-tutorial.rom.test.ts`).

What each part can do beyond this is in the [modding guide](modding.md).

**You need** the OpenSinnoh checkout set up as in the [README](../README.md#development), your own Platinum ROM and a
text editor. Run all commands from the checkout's folder.

## 1. Start

Import your game once. This takes about 20 seconds, and the result stays on your computer:

```sh
pnpm opensinnoh import "/path/to/platinum.nds" --output .opensinnoh-cache/platinum
```

Then make a mod and play it:

```sh
pnpm opensinnoh new my-mod
pnpm opensinnoh dev mods/my-mod
```

Open the second link it prints, the one that starts with **my-mod**. A new game starts in Twinleaf Town, and a boy
stands in front of you. Talk to him (the Z key). Leave the command running: when you save a file, the game takes the
change by itself.

You now have a folder `mods/my-mod`. Four things in it matter:

| File | What it is |
|---|---|
| `pack.json` | The mod's name card: its id, name, author and version. Put your name in it. |
| `data.json` | Everything you add, as lists of **records**: texts, places, Trainers, Pokémon, … |
| `patches.json` | Changes to records the game already has. Here: the boy, added to Twinleaf Town. |
| `scripts/` | What people say and do, in TypeScript. |

Everything has an **id** in two parts: whose it is, a colon, and its name. Yours start with `my-mod:`, the game's with
`platinum:`.

## 2. A place, a person and a battle

The place is a clubhouse. It uses the rooms and furniture of a house in the game, by their ids: a mod never copies them.
Replace `mods/my-mod/data.json` with this:

```json title="data.json"
{
  "zones": [
    {
      "id": "my-mod:CLUBHOUSE",
      "name": "Clubhouse",
      "matrix": "platinum:matrix/123",
      "area": "platinum:area/20",
      "camera": "platinum:CAMERA_TYPE_INTERIOR_ORTHOGRAPHIC",
      "mapType": "indoors",
      "weather": "platinum:OVERWORLD_WEATHER_CLEAR",
      "music": { "day": "platinum:SEQ_TOWN01_D", "night": "platinum:SEQ_TOWN01_N" },
      "flags": { "bike": false, "running": false, "escapeRope": false, "fly": false },
      "battleBackground": "platinum:BACKGROUND_INDOORS_1",
      "mapScripts": { "onFrame": [] },
      "events": {
        "bgs": [],
        "coords": [],
        "warps": [{ "x": 4, "z": 8, "toZone": "platinum:MAP_HEADER_TWINLEAF_TOWN", "toWarp": 2 }],
        "objects": [
          {
            "localId": 1, "sprite": "platinum:OBJ_EVENT_GFX_COLLECTOR", "label": "my-mod:Club_Host",
            "x": 4, "z": 4, "y": 0, "facing": "down", "movementType": 15, "trainerType": 0,
            "data": [0, 0, 0], "range": { "x": 0, "z": 0 }
          },
          {
            "localId": 2, "sprite": "platinum:OBJ_EVENT_GFX_SCHOOL_KID_F", "label": "my-mod:Club_Mira",
            "x": 8, "z": 5, "y": 0, "facing": "down", "movementType": 15, "trainerType": 0,
            "data": [0, 0, 0], "range": { "x": 0, "z": 0 }
          }
        ]
      }
    }
  ],
  "trainers": [
    {
      "id": "my-mod:TRAINER_MIRA",
      "name": "Mira",
      "class": "platinum:TRAINER_CLASS_SCHOOL_KID_FEMALE",
      "className": "my-mod:Text_ClassMember",
      "gender": "female",
      "double": false,
      "party": [{ "species": "platinum:SPECIES_STARLY", "level": 4, "ivs": 0, "pid": 123456, "otId": 54321, "ballSeal": 0 }],
      "items": [],
      "ai": 1,
      "classPrize": 5,
      "encounterBgm": "platinum:SEQ_EYE_GIRL",
      "messages": { "defeat": "my-mod:Text_MiraDefeat" }
    }
  ],
  "flags": [
    { "id": "my-mod:FLAG_GOT_PARTNER", "initial": false, "scope": "saved" },
    { "id": "my-mod:FLAG_BEAT_MIRA", "initial": false, "scope": "saved" }
  ],
  "texts": [
    { "id": "my-mod:Text_Ask", "text": "We have a clubhouse in town.\nWould you like to see it?" },
    { "id": "my-mod:Text_AskLater", "text": "Come by any time!" },
    { "id": "my-mod:Text_HostGift", "text": "Welcome to the club!\nTake this Pokémon with you." },
    { "id": "my-mod:Text_HostAfter", "text": "Mira over there would like\nto battle you." },
    { "id": "my-mod:Text_MiraNoPokemon", "text": "You have no Pokémon yet?\nAsk our host for one!" },
    { "id": "my-mod:Text_MiraBefore", "text": "A new member!\nLet's battle!" },
    { "id": "my-mod:Text_MiraDefeat", "text": "You are good at this!" },
    { "id": "my-mod:Text_MiraAfter", "text": "That was fun.\nI will train some more." },
    { "id": "my-mod:Text_ClassMember", "text": "Club Member" }
  ]
}
```

Some words in it:

- A **zone** is a place. Its `objects` are the people in it, its `warps` the ways out. This one leads to the third
  house door of Twinleaf Town (`toWarp` counts from 0).
- **`x` and `z`** are tiles, from the left and from the top.
- A **flag** remembers a yes or no in the player's save: did they get the Pokémon, did they beat Mira.
- A Trainer's Pokémon has two made-up numbers, `pid` and `otId`, which decide its nature and gender. Use different ones
  for each Pokémon; with the same small number for both it is shiny.
- In a text, `\n` starts the second line. A line fits about 30 characters.

Now the scripts. Replace `mods/my-mod/scripts/greeter.ts`, so that the boy takes the player there:

```ts title="scripts/greeter.ts"
import { eq, label, map, text, variable } from '@opensinnoh/script';

const RESULT = variable('platinum:VAR_RESULT');

export default [
  label('my-mod:Greeter', (s) => {
    s.lockAll();
    s.facePlayer();
    s.message(text('my-mod:Text_Ask'));
    s.showYesNoMenu(RESULT); // writes 0 for YES
    s.if(
      eq(RESULT, 0),
      (s) => {
        s.closeMessage();
        s.warp(map('my-mod:CLUBHOUSE'), 0, 4, 7, 0); // to tile 4, 7, looking up
      },
      (s) => {
        s.message(text('my-mod:Text_AskLater'));
        s.waitButton();
        s.closeMessage();
      },
    );
    s.releaseAll();
    s.end();
  }),
];
```

And add a second file, `mods/my-mod/scripts/club.ts`, for the two people inside:

```ts title="scripts/club.ts"
import { eq, flag, label, species, text, trainer, variable, type Script, type Text } from '@opensinnoh/script';

const RESULT = variable('platinum:VAR_RESULT');
const GOT_PARTNER = flag('my-mod:FLAG_GOT_PARTNER');
const BEAT_MIRA = flag('my-mod:FLAG_BEAT_MIRA');
const MIRA = trainer('my-mod:TRAINER_MIRA');

/** Says a line, waits for a button and closes the box. */
function say(s: Script, line: Text): void {
  s.message(line);
  s.waitButton();
  s.closeMessage();
}

export default [
  label('my-mod:Club_Host', (s) => {
    s.lockAll();
    s.facePlayer();
    s.if(GOT_PARTNER, (s) => {
      say(s, text('my-mod:Text_HostAfter'));
      s.releaseAll();
      s.end();
    });
    say(s, text('my-mod:Text_HostGift'));
    s.givePokemon(species('platinum:SPECIES_BIDOOF'), 5, 0, RESULT); // level 5, holding nothing
    s.setFlag(GOT_PARTNER);
    say(s, text('my-mod:Text_HostAfter'));
    s.releaseAll();
    s.end();
  }),

  label('my-mod:Club_Mira', (s) => {
    s.lockAll();
    s.facePlayer();
    s.if(BEAT_MIRA, (s) => {
      say(s, text('my-mod:Text_MiraAfter'));
      s.releaseAll();
      s.end();
    });
    s.getPartyCount(RESULT);
    s.if(eq(RESULT, 0), (s) => {
      say(s, text('my-mod:Text_MiraNoPokemon'));
      s.releaseAll();
      s.end();
    });
    s.playTrainerEncounterBgm(MIRA);
    say(s, text('my-mod:Text_MiraBefore'));
    s.startTrainerBattle(MIRA, 0);
    s.checkWonBattle(RESULT);
    s.if(eq(RESULT, 0), (s) => {
      s.blackOutFromBattle(); // lost: back to the last Pokémon Center, as always
      s.releaseAll();
      s.end();
    });
    s.setFlag(BEAT_MIRA);
    say(s, text('my-mod:Text_MiraAfter'));
    s.releaseAll();
    s.end();
  }),
];
```

Save, and talk to the boy again. If the game says that the mod was not reloaded, the message names the file and what is
wrong with it. You can ask for the full list at any time:

```sh
pnpm opensinnoh check mods/my-mod
```

It ends with `my-mod: ok (0 errors, 0 warnings, …)`, or lists what to fix, each with its record and field. It also
tells you when a text is too long for the message box, and when the same list is in `data.json` twice.

**To start in the clubhouse** while you work on it, change `mods/my-mod/dev.json` and run `dev` again:

```json title="dev.json"
{ "at": "my-mod:CLUBHOUSE,4,7,up" }
```

## 3. A Pokémon, a move and an item

The Pokémon is Glimlet, a small lamp spirit. It needs three pictures from you, as PNG files with a transparent
background. Put them in `mods/my-mod/pokemon/`:

| File | Size | What is in it |
|---|---|---|
| `glimlet.png` | 160×160 | Four pictures of 80×80: on top the front, twice (the second is its other pose), below them the back, twice |
| `glimlet-shiny.png` | 160×160 | The same in its shiny colours |
| `glimlet-icon.png` | 32×64 | Two pictures of 32×32, one below the other: the small icon of the party menu |

and one for the item, 32×32, as `mods/my-mod/items/lamp-oil.png`. The pictures may repeat: a Pokémon that holds still
has the same picture twice.

Add these lists to `data.json`, beside the ones that are there (`texts` exists already: put the new texts in it):

```json title="data.json" add
{
  "species": [
    {
      "id": "my-mod:SPECIES_GLIMLET",
      "name": "GLIMLET",
      "baseStats": { "hp": 45, "attack": 35, "defense": 40, "speed": 50, "spAttack": 60, "spDefense": 45 },
      "types": ["platinum:TYPE_FIRE", "platinum:TYPE_GHOST"],
      "abilities": ["platinum:ABILITY_FLASH_FIRE", null],
      "catchRate": 190,
      "baseExp": 60,
      "evYield": { "hp": 0, "attack": 0, "defense": 0, "speed": 0, "spAttack": 1, "spDefense": 0 },
      "heldItems": { "common": null, "rare": null },
      "genderRatio": 127,
      "hatchCycles": 20,
      "baseFriendship": 70,
      "growthRate": "platinum:EXP_RATE_MEDIUM_FAST",
      "eggGroups": ["platinum:EGG_GROUP_AMORPHOUS", "platinum:EGG_GROUP_AMORPHOUS"],
      "safariFleeRate": 90,
      "learnset": [
        { "level": 1, "move": "my-mod:MOVE_LAMPLIGHT" },
        { "level": 1, "move": "platinum:MOVE_ASTONISH" },
        { "level": 12, "move": "platinum:MOVE_CONFUSE_RAY" }
      ],
      "tms": [],
      "evolutions": [],
      "eggMoves": [],
      "eggSpecies": "my-mod:SPECIES_GLIMLET"
    }
  ],
  "pokemonSprites": [
    {
      "id": "my-mod:SPECIES_GLIMLET",
      "forms": [
        {
          "atlas": "my-mod:pokemon/glimlet.png",
          "shinyAtlas": "my-mod:pokemon/glimlet-shiny.png",
          "icon": "my-mod:pokemon/glimlet-icon.png",
          "front": { "y": 0, "yOffset": 0 },
          "back": { "y": 80, "yOffset": 0 }
        }
      ],
      "front": { "frames": [{ "frame": 1, "ticks": 10, "dx": 0, "dy": 0 }, { "frame": 0, "ticks": 10, "dx": 0, "dy": 0 }], "animation": 0, "startDelay": 0, "cryDelay": 0 },
      "back": { "frames": [{ "frame": 0, "ticks": 10, "dx": 0, "dy": 0 }], "animation": 0, "startDelay": 0, "cryDelay": 0 },
      "yOffset": 0,
      "shadow": { "x": 0, "size": 1 }
    }
  ],
  "cries": [{ "id": "my-mod:SPECIES_GLIMLET", "sequence": "platinum:SEQ_PV001", "bank": "platinum:BANK_PV461", "frames": 153 }],
  "moves": [
    {
      "id": "my-mod:MOVE_LAMPLIGHT",
      "name": "Lamplight",
      "description": "my-mod:Text_LamplightInfo",
      "type": "platinum:TYPE_FIRE",
      "category": "special",
      "power": 45,
      "accuracy": 100,
      "pp": 25,
      "priority": 0,
      "effect": "platinum:BATTLE_EFFECT_BURN_HIT",
      "effectChance": 10,
      "target": "SINGLE_TARGET",
      "flags": ["CAN_PROTECT", "CAN_MIRROR_MOVE"],
      "contest": { "effect": 5, "type": 1 },
      "animation": "platinum:MOVE_EMBER"
    }
  ],
  "items": [
    {
      "id": "my-mod:ITEM_LAMP_OIL",
      "name": "Lamp Oil",
      "plural": "my-mod:Text_LampOils",
      "description": "my-mod:Text_LampOilInfo",
      "icon": "my-mod:items/lamp-oil.png",
      "pocket": "medicine",
      "price": 200,
      "holdEffect": "NONE",
      "holdParam": 0,
      "pluckEffect": 0,
      "fling": { "effect": 0, "power": 30 },
      "preventToss": false,
      "canRegister": false,
      "fieldUse": 1,
      "battlePocket": 4,
      "battleUse": 2,
      "partyUse": { "flags": ["hpRestore"], "stages": {}, "evs": {}, "hp": 30, "pp": 0, "friendship": [0, 0, 0] }
    }
  ],
  "texts": [
    { "id": "my-mod:Text_LamplightInfo", "text": "A warm light shines\nat the foe. It may\nleave a burn." },
    { "id": "my-mod:Text_LampOils", "text": "Lamp Oils" },
    { "id": "my-mod:Text_LampOilInfo", "text": "Oil for a small lamp.\nIt restores the HP of one Pokémon\nby 30 points." }
  ]
}
```

- The **move** does what the game's Ember does (`effect`), with your numbers, and looks like Ember (`animation`).
- The **item** is a Potion with 30 HP. The game's items are good to copy the numbers from (`data.json` in
  `.opensinnoh-cache/platinum`).
- The **cry** is one of the game's, named by its id.

Sell the item in every Poké Mart and give Mira a Glimlet too. The shop belongs to the game, so it is a patch: add this
to the list in `patches.json`:

```json title="patches.json" add
[
  {
    "registry": "marts",
    "id": "platinum:MART_COMMON",
    "operations": [{ "op": "add", "path": "/items/-", "value": { "item": "my-mod:ITEM_LAMP_OIL", "minBadges": 0 } }]
  }
]
```

In `scripts/club.ts` the host now gives a Glimlet. Change the species in his line:

```ts title="scripts/club.ts" replace="platinum:SPECIES_BIDOOF"
my-mod:SPECIES_GLIMLET
```

and in `data.json` Mira's party:

```json title="data.json" replace="platinum:SPECIES_STARLY"
my-mod:SPECIES_GLIMLET
```

A game that is running keeps the Pokémon it has: reload the page to start a new game and meet the host again.

## 4. Play it by itself

A replay is a list of button presses with checks in between. It plays your mod without a screen and tells you when a
later change breaks it. This one follows the boy, gets the Glimlet and leaves again. Save it as
`mods/my-mod/replays/visit.replay`:

```replay title="replays/visit.replay"
warp platinum:MAP_HEADER_TWINLEAF_TOWN 118 887 right
until idle
+1 press a
+1 release a
until yesno
+1 press a
+1 release a
until idle
+0 assert position my-mod:CLUBHOUSE 4 7
# To the host: around the table, from the right.
+1 press right
until position 5 7
+0 release right
until idle
+1 press up
until position 5 4
+0 release up
until idle
+1 press left
+4 release left
until idle
+1 press a
+1 release a
advance text 3000
until idle 3000
+0 assert party 0 my-mod:SPECIES_GLIMLET
+0 assert flag my-mod:FLAG_GOT_PARTNER true
# Back to the door, and out.
+1 press down
until position 5 8
+0 release down
until idle
+1 press left
until position 4 8
+0 release left
until idle
+1 press down
+10 release down
until idle 3000
+0 assert map platinum:MAP_HEADER_TWINLEAF_TOWN
```

This one starts beside Mira, with a strong Glimlet so that the battle is won. Lines that set something up (`party`,
`warp`, `set flag`) come first. Save it as `mods/my-mod/replays/battle.replay`:

```replay title="replays/battle.replay"
party 0 my-mod:SPECIES_GLIMLET 40 my-mod:MOVE_LAMPLIGHT
warp my-mod:CLUBHOUSE 8 6 up
until idle
+1 press a
+1 release a
advance text 3000
battle auto 20000
advance text 20000
until idle 3000
+0 assert flag my-mod:FLAG_BEAT_MIRA true
```

Then play them all:

```sh
pnpm opensinnoh test mods/my-mod
```

## 5. Share it

```sh
pnpm opensinnoh pack mods/my-mod
```

This checks the mod once more and writes `mods/my-mod-0.1.0.zip`. To play it as others will, open OpenSinnoh with your
game imported, go to Options › Data › INSTALL A MOD, pick the .zip and turn the mod on in the list below. (Stop the
`dev` command first, or use opensinnoh.com: while `dev` serves the mod, its copy is the one that plays.)

Before you give it to somebody: raise `version` in `pack.json` with every new .zip, and read
[what you may never share](modding.md#rom-content-what-you-may-never-share). A mod holds your own words, pictures and
scripts, and names the game's by id.

**Next**: a [map drawn by you](modding.md#a-map-of-your-own), [Trainers who spot the
player](modding.md#a-map-of-your-own), [scripts in full](modding.md#scripts-in-typescript), [items that run a
script](modding.md#items-that-run-a-script).
