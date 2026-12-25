# Field moves, terrain and weather

Decomp notes behind the HM obstacles, the bike, terrain and weather. Counts were measured on Platinum US rev0.

## HM obstacles

Obstacle scripts are in `res/field/scripts/scripts_field_moves.s`. Each checks `FindPartySlotWithMove` and the badge,
then asks yes/no.

| HM | Trigger (decomp) | Badge | Where |
|---|---|---|---|
| Cut | object `FieldMoves_CutTree` | FOREST | 49 trees, 14 zones |
| Rock Smash | object `FieldMoves_Rock`; the smash's encounter and item roll use the encounter PRNG stream | COAL | 590 rocks, 44 zones |
| Strength | object `FieldMoves_Boulder` sets `FLAG_STRENGTH_ACTIVE`; the push is native movement that reads the flag (`field_control.c`) | MINE | 49 boulders, 13 zones |
| Surf | A facing water → `Field_TileBehaviorToScript` → `FIELD_MOVES 4` → `use_surf` | FEN | 55 zones |
| Waterfall | A facing `WATERFALL` → `FIELD_MOVES 6` | BEACON | 55 tiles, 6 zones |
| Rock Climb | `PlayerAvatar_CanUseRockClimb` → `FIELD_MOVES 3` | ICICLE | 247 tiles |
| Defog | menu only: `do_defog_func` → `FLAG_DEFOG_ACTIVE`, weather CLEAR | RELIC | fog on 51 zones |
| Flash | menu only: `do_flash_func` → `FLAG_FLASH_ACTIVE`, weather CLEAR | none | `DARK_FLASH`, Wayward Cave 1F |

Menu moves go through a port of `FieldMoves_SetUsableMoves` (game `useFieldMove`): it reads the facing tile's
behaviour, the weather, the badges and the party's moves, then starts `FIELD_MOVES 8–15`.

**Clearing rules** (`field_map_change_flags.c`):
- `FLAG_STRENGTH_ACTIVE` clears on every map change.
- Flash and Defog clear only on a warp into a non-cave map.
- On a warp, surfing becomes walking, and cycling becomes walking when the map header disallows the bike.

## The bike

- The B button toggles the gear (`PlayerAvatar_TryCyclingGearChange`, `player_move.c`); it is ignored on ramps.
- Slopes need speed ≥ 3 (`player_move.c`): a run-up in gear 1 climbs, a standstill does not.

## Tile behaviours

Walkable behaviours beyond the basics, as tiles / zones:
- mud 4.3k / 7; snow 5.1k / 8; mountain floor 5.4k / 3;
- bridges 2k / 20+; bike bridges 223 / 4, slopes 34 / 5, ramps 24 / 4;
- ice 823 / 7; slides 58 / 1 (Fuego Ironworks);
- puddles 1.4k / 13; shallow water 346 / 5; reflective 444 / 5;
- very tall grass 1.1k / 3; warp panels 86 / 13; escalators 17.

## Weather

22 weather values are used across the 567 playable zones:

| Weather | Zones |
|---|---|
| clear | 434 |
| fog (14) | 51 |
| 29 | 32 (Mt. Coronet 4F–6F, Solaceon Ruins, Snowpoint Temple) |
| 27 | 12 (Old Chateau, Lost Tower) |
| CLEAR_13 | 6 |
| CLEAR_8 | 5 |
| 26 | 5 (Galactic HQ) |
| yearly | 5 (Routes 212 South, 213 and 216, Acuity Lakefront, Snowpoint) |
| 23 | 3 (Eterna Forest) |
| 28 | 3 (Stark Mountain rooms) |
| heavy snow, ashfall (Stark Mountain outside, Route 227), 30 | 2 each |
| cloudy, rain (Route 215), blizzard (Route 217), sandstorm (Route 228), dark Flash | 1 each |

How weather works on the DS:
- `FieldOverworldState.weather` is saved.
- It is set on every map change and connection crossing. Yearly values are resolved from the saved date.
- Script commands 0C3 and 0C4 set it to CLEAR.
- Defog and Flash eligibility and encounter rates read it.
- Fog is hard-coded per weather task in the 31-entry table in `ov5_021D5EB8.c`; `fog_manager.c` only applies it. Fog
  density is in DS depth units (slope and offset), mapped through the DS projection.
- Weather draws no simulation random numbers.

The DS draws weather particles as OAM sprites (not SPL): each task has an OAM set in `weather_sys.narc`, listed by the
sprite resource tables in members 61–64 (characters, palettes, cells, animations; set index = the task table's particle
resource). The sprites never animate: a spawn picks a frame (`Sprite_SetAnimFrame`), and the task's own update moves
it once a tick in a 48-sprite pool. Positions wrap into x −64..319, y −64..256 (ov5_021D630C), so rain placed 96 px
above the screen starts at y 160. Every task but the blizzard's moves its sprites against the camera target's motion
(ov5_021D7028: 256 px across the view's width at the target, 190.55 px down its height), so the snow stays with the
field when the player walks. A map load starts the task at full and prewarms it (ov5_021D7568). The hail task works
out a move but never applies it: its sparkles stay where they appear. The `weathers` registry carries the OAM set, the
spawners, fog, light and the darkness radius; the renderer ports each task's spawn and update
(`packages/render/src/weather-particles.ts`) and runs one per DS screen of a wider view, clipped to it.

CLEAR_8 (the Pokémon League) and CLEAR_13 put their BG (CLEAR_8: the fog BG) at priority 3, behind the 3D layer, at
EVA 16 over the backdrop: it shows where the field's rear plane is clear, as the sky behind the League in the Vista
Lighthouse binoculars. The dark-Flash circle is screen-space on
the DS; the engine pins it to the player at DS scale and darkens the extra width of wide screens.

Weather 23 (Eterna Forest) is one BG over the 3D layer at EVA 7, no particles. It follows the camera, whole across and
three quarters down, and a 64-entry table in overlay 5 sways it up to two dots to one side, an entry every eight ticks
(ov5_021DB144). The import reads the table (`Weather.layer.follow`); the picture repeats every 256 dots both ways, so a
wider or taller view shows no edge.

Edge marking is on for field maps: `area_data.c` sets the indoor and outdoor edge tables.

## Field effects

The decomp has 39 `FIELD_EFFECT_RENDERER_*`. The engine draws those seen on common paths from the ROM's `fldeff`
models: grass rustle, the shadow model, ledge dust, footprints in sand and snow, splashes and ripples, the surf blob,
reflections, sinking into mud and snow, bike tracks, the exit mats' arrow, disguised trainers' mounds and smoke, the Cut, Rock Smash and Strength animations, and warp panels.
The rest are logged as `render:fldeff-<n>`.
