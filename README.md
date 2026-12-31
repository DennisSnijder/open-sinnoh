<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/wordmark-dark.svg">
    <img src="docs/brand/wordmark-light.svg" alt="OpenSinnoh" width="464" height="88">
  </picture>
</p>

<p align="center">
  An open-source reimplementation of the Nintendo DS Pokémon games, Platinum first, playable in the browser.
</p>

<p align="center">
  <a href="https://play.opensinnoh.com"><b>Play</b></a> ·
  <a href="https://opensinnoh.com">Website</a> ·
  <a href="https://discord.gg/DHKCWq9WkF">Discord</a> ·
  <a href="STATUS.md">Status</a> ·
  <a href="ROADMAP.md">Roadmap</a>
</p>

OpenSinnoh is an engine, not an emulator. It reimplements the game's systems in TypeScript (the
overworld, the script engine, battles, menus, audio) and runs them on the data of Pokémon Platinum. It plays
in any modern browser on desktop and phone, with keyboard, controller or touch, and can be installed as an app.

**Bring your own ROM.** This repository and the website hold no game files, and nothing extracted from one; the
website shows pictures and a video of the game running. You choose a dump of a cartridge you own; the importer
converts it inside your browser, and the result and
your saves stay on your device.

## Status

Beta. The whole of Pokémon Platinum is playable on real game data, from the new game to the Elite Four, the
Hall of Fame and the credits, then on into the post-game:

- **Story:** every story event, gym and rival fight, the Galactic storyline, the Distortion World and
  Giratina, the Elite Four and Cynthia, the Hall of Fame and the credits.
- **Battles:** wild, trainer, double and tag battles on the Pokémon Showdown simulator with Platinum's data
  and trainer AI, the DS battle scene and touch command card, and the move animations from the game's own
  animation scripts.
- **The world:** all of Sinnoh with the DS's movement, terrain, weather, day and night, HM moves, gym puzzles,
  Fly, the Great Marsh and the Safari Game, berries, honey trees, the Poké Radar, swarms, the Underground
  (mining, traps, secret bases), Super Contests against the game's rivals, Poffins and Amity Square, eggs and the
  Day Care, the Pokétch with all 25 apps.
- **Post-game:** the National Pokédex, Stark Mountain, the five Battle Frontier facilities (the Tower also with
  a partner), legendaries and roamers, and the event legendaries through Mystery Gift with gift codes.
- **Quality of life (optional):** following Pokémon (with HeartGold's follower sprites as an add-on imported
  from your own HeartGold or SoulSilver ROM), auto-run, fast-forward, a registered-item wheel, the repeat-Repel prompt,
  EV/IV view, renaming from the summary, a Pokédex name search, a suspend point, remappable controls, zoom,
  and accessibility options (reduce flashing, screen-reader announcements).
- **Mobile:** a single-screen layout made for phones in portrait and landscape, touch controls, offline play
  after the first visit.
- **Johto (optional, early):** after the Hall of Fame, a boat from Canalave to New Bark Town, with your own team and
  save. Johto comes from your own HeartGold or SoulSilver ROM (see [Johto](#johto) below); its
  whole story, from New Bark Town over the eight Johto badges and Team Rocket's end to Ho-Oh, Lugia, the Indigo Plateau
  and the credits.
- **Mods (optional):** installed from a .zip in Options › Data, and made with the tools and guide in
  [docs/modding.md](docs/modding.md).

Still to come: Johto's side trips. Wireless and Wi-Fi features are out of scope: they answer as "no connection". See
[STATUS.md](STATUS.md) for the current state and [ROADMAP.md](ROADMAP.md) for what's next.

## Supported ROMs

| Game | Region and revision | SHA-1 of the whole `.nds` file | Use |
|---|---|---|---|
| Pokémon Platinum | US, rev 0 | `ce81046eda7d232513069519cb2085349896dec7` | The game |
| Pokémon Platinum | US, rev 1 | `0862ec35b24de5c7e2dcb88c9eea0873110d755c` | The game |
| Pokémon Platinum | Europe (English), rev 10 | `8d15cd443d4e83e20493c79d3f9dc408c4f51ae0` | The game |
| Pokémon Platinum | Europe (English), rev 10, header signature empty | `6b1bd310a0f7293b0d6b260cc6684183146270cc` | The game |
| Pokémon Platin-Edition | Germany, rev 0 | `d40f19ac24d67c721a4ab25e1c013154443d75b4` | The game, in German |
| Pokémon Platin-Edition | Germany, rev 0, header signature empty | `5d009a175c77d4387cde26d34efb71aee825a938` | The game, in German |
| Pokémon Version Platine | France, rev 0 | `41ea92f794560e347cd9509f5ec9e9d479a4bbf1` | The game, in French |
| Pokémon Version Platine | France, rev 0, header signature empty | `62f9ec7a412d06bd518f7dc065e4612812e327b9` | The game, in French |
| Pokémon Edición Platino | Spain, rev 0 | `12faf0dbcf0fb558438e464afbfe7c5b5e79e8c6` | The game, in Spanish |
| Pokémon Edición Platino | Spain, rev 0, header signature empty | `d30289ddffc5a5f91cdf72dc26fb66c8e9f17c4e` | The game, in Spanish |
| Pokémon Versione Platino | Italy, rev 0 | `19148e7a38e731680fb2a045ed112b115be90fc2` | The game, in Italian |
| Pokémon Versione Platino | Italy, rev 0, header signature empty | `7b888e056042b9018f9ea6903706c75dcabf37ad` | The game, in Italian |
| ポケットモンスター プラチナ | Japan, rev 0 | `5b460ab10358fba74d14a704db0d9517172ee3b6` | The game, in Japanese |
| 포켓몬스터Pt 기라티나 | Korea, rev 0 | `f811d9c7ab5262f593012da794c2fa81dbcdbcc1` | The game, in Korean |
| Pokémon HeartGold | US, rev 0 | `4fcded0e2713dc03929845de631d0932ea2b5a37` | Optional add-on: Johto and follower sprites |
| Pokémon HeartGold | US, rev 0, header signature empty | `30793e274fb4c7ba070ae226edbdfe355504b1f5` | Optional add-on: Johto and follower sprites |
| Pokémon Goldene Edition HeartGold | Germany, rev 0 | `13b6853aa93121069df1d17446d3ecb36872aecf` | Optional add-on: Johto and follower sprites, in German (not tried yet) |
| Pokémon Edición Oro HeartGold | Spain, rev 0 | `237cc2e34e51dc291eb61238b8e75f9e78ba1285` | Optional add-on: Johto and follower sprites, in Spanish |
| Pokémon Edición Oro HeartGold | Spain, rev 0, header signature empty | `29f9682b7f08f9ee94fe9fa74f2a6cb7c64b0505` | Optional add-on: Johto and follower sprites, in Spanish |
| Pokémon Versione Oro HeartGold | Italy, rev 0 | `6b7f9bff57eb58bc8d6e48e9e5c370719458c721` | Optional add-on: Johto and follower sprites, in Italian |
| Pokémon Versione Oro HeartGold | Italy, rev 0, header signature empty | `a3d9cb8fd5c4db4e067c5da74c043525eb2610fa` | Optional add-on: Johto and follower sprites, in Italian |
| Pokémon SoulSilver | US, rev 0 | `f8dc38ea20c17541a43b58c5e6d18c1732c7e582` | Optional add-on: Johto and follower sprites (not tried yet) |
| Pokémon Silberne Edition SoulSilver | Germany, rev 0 | `576cdb7eec728c49aed85b9dd7e1e084ba1f08f9` | Optional add-on: Johto and follower sprites, in German |
| Pokémon Silberne Edition SoulSilver | Germany, rev 0, header signature empty | `277a11721d79f85d97abbf16683cf9fafef528db` | Optional add-on: Johto and follower sprites, in German |
| Pokémon Edición Plata SoulSilver | Spain, rev 0 | `beaae88bb1dc7d09de5f393a67ef0559bde508c8` | Optional add-on: Johto and follower sprites, in Spanish (not tried yet) |
| Pokémon Versione Argento SoulSilver | Italy, rev 0 | `e137acf711e0b14c297abf0254e5b4a9263338e7` | Optional add-on: Johto and follower sprites, in Italian (not tried yet) |

The game and OpenSinnoh's own screens speak the ROM's language ([docs/translating.md](docs/translating.md)). Johto speaks the language of the ROM it comes from, also beside a Platinum in another language. Other dumps are refused with a message. The list lives in `packages/nds/src/supported-roms.ts`.

### Johto

Johto is an optional expansion for after the story, for players who also own Pokémon HeartGold or SoulSilver:

1. Add your HeartGold or SoulSilver ROM under **Sail on to Johto** on the ROM page, before, while or after Platinum imports, or later
   in **Options › Data › Johto ROM**. Nothing from it is uploaded; what is imported stays in your browser like
   Platinum's, with a copy of the ROM for updates when there is room (about 210 MB more in all). It also gives every Pokémon its HeartGold sprite to follow you with.
2. That turns Johto on. **Options › Data** has the switch (if you added your ROM in an earlier version, turn it on there).
3. After you have entered the Hall of Fame, a sailor waits on Canalave City's dock, beside Eldritch. He sails to
   New Bark Town, and the sailor on New Bark's shore takes you home at any time.

Your save stays one Platinum save. Johto can be turned off again while nothing in the save is from it (you are in
Sinnoh, with no Pokémon or item from Johto); otherwise Options says what still uses it.

## Development

Requires Node 24 and pnpm 10 (`corepack enable` picks the pinned pnpm version). No ROM and no environment
variables are needed to build, test or run the fixture game.

```sh
pnpm install
pnpm dev          # the dev server with the original fixture pack and a demo mod
pnpm check        # lint, typecheck, unit tests and fixture replays (the merge gate without a ROM)
pnpm build        # the static production build in dist/
pnpm site:dev     # the opensinnoh.com landing page
```

`pnpm dev` prints two URLs. The **Packs** URL (`http://127.0.0.1:5173/?packs=fixture,demo-mod`) starts the
small original fixture game. The plain URL opens the ROM page; to play your own ROM in development, import
it there as a player would.
Add `?debug=1` to the URL for the developer tools overlay (warp, flags and vars, items, Pokémon, clock); see
[docs/development.md](docs/development.md). Deploying: [docs/deploying.md](docs/deploying.md).

### Making mods

[Your first mod](docs/modding-tutorial.md) goes from an empty folder to a place, a battle and a Pokémon of your own.
[docs/modding.md](docs/modding.md) is the modder's guide: a five-minute start (`pnpm opensinnoh new my-mod`, play it
with `opensinnoh dev`, zip it with `opensinnoh pack` and install it in Options › Data), then records, patches,
scripts in TypeScript, static encounters, saves, models, and what of the game may never be shared.

### Tests

- **Unit and fixture tests** (`pnpm check`) use only original fixture data (`packs/fixture`) and bytes made by
  our own writers. They need no ROM.
- **ROM tests** read the ROM path from `OPENSINNOH_NDS_ROM`, the HeartGold and Johto tests also from
  `OPENSINNOH_HGSS_ROM`, and are skipped without it. They share one cached import in `.opensinnoh-cache/` (gitignored, never
  committed).

  ```sh
  OPENSINNOH_NDS_ROM="/path/to/platinum.nds" OPENSINNOH_HGSS_ROM="/path/to/heartgold.nds" pnpm test
  ```

- **Browser tests** (Playwright) run the real app on desktop and phone viewports:

  ```sh
  pnpm test:browser tests/browser/app-shell.spec.ts                       # one spec, no ROM
  OPENSINNOH_NDS_ROM="/path/to/platinum.nds" pnpm test:browser             # the full suite
  pnpm test:browser:changed                                                # specs touched by your change
  ```

- **Replays** play scripted inputs headless and assert on the game state: the story checkpoints from a new
  game to the credits, and per-system replays (`tests/rom-replays/`, `packs/*/replays/`).

More in [docs/testing.md](docs/testing.md) and [docs/browser-tests.md](docs/browser-tests.md).

### Repository layout

| Path | What it is |
|---|---|
| `packages/contracts` | The shared types and interfaces between packages (versioned, see `docs/contracts.md`) |
| `packages/core` | IDs, the PRNG, the clock, the replay format and the game rules that need no I/O |
| `packages/nds` | ROM containers (NitroFS, NARC), compression and the supported-ROM list |
| `packages/importer` | Converts a ROM into a pack: records, scripts, models, textures, sprites, audio |
| `packages/g3d` | DS 3D models and animations (NSBMD, NSBTX, BCA and friends) to glTF |
| `packages/text` | The game's fonts and text layout |
| `packages/vm` | The script engine (Platinum's script commands and the Battle Frontier's) |
| `packages/script` | Mods' scripts in TypeScript: the typed commands and the build to what the engine runs |
| `packages/sandbox` | Runs a mod's own code apart from the page |
| `packages/world` | The overworld simulation: movement, collision, NPCs, warps, terrain, weather |
| `packages/render` | The three.js renderer for the field and the DS 3D pipeline's look |
| `packages/battle` | Battles: the simulator adapter, the controller, trainer AI, move animations |
| `packages/services` | Game services: marts, the PC, the Day Care, berries, Mystery Gift, the Battle Frontier, contests |
| `packages/cart-save` | Reads a Platinum cartridge save into one of ours, and writes ours as one |
| `packages/menus` | Headless models of the game's menus and screens |
| `packages/audio` | The DS sound archive: a sequencer and synth in an AudioWorklet |
| `packages/game` | The game: state, the loop, saves, packs and mods, the replay runner |
| `packages/ui` | OpenSinnoh's own design system and brand (`docs/design-system.md`) |
| `packages/app` | The browser app: the ROM page and import worker, screens, input, storage, telemetry |
| `packages/cli` | The `opensinnoh` command: make, check, play and pack a mod, replays, sweeps, script coverage |
| `packs/` | Original content: the `fixture` game and its `demo-mod`, the `demo` without a ROM, and the mods the app comes with: `platinum-demo`, `aurora-isle`, `fogbound-valley` and `johto` |
| `site/` | The opensinnoh.com landing page |
| `tests/` | Integration, ROM, replay and browser tests |
| `tools/` | Scripts for fixtures, performance budgets, brand assets and test tooling |
| `docs/` | Design decisions, research notes, the contracts and the design system |

`reference-projects/` is not part of the repository: it is a gitignored, local-only checkout of reference
material (the pret decompilations) that some contributors keep for names and offsets.

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md), then [AGENTS.md](AGENTS.md): it has the hard rules (no ROM
content, ever), the code style and the checks to run, for people and AI assistants alike. [docs/decisions.md](docs/decisions.md) explains the design
decisions and their reasons, and `docs/research/` holds the format and parity notes. Questions and playtest
reports are welcome on [Discord](https://discord.gg/DHKCWq9WkF). Report security problems privately
([SECURITY.md](SECURITY.md)). Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Privacy

Your ROM, the imported data and your saves never leave your device. The game keeps a copy of your ROMs in your
browser, so updates do not ask for the files again; you can delete them in Options › Data. The deployed game can send anonymous
error reports and a speed summary, and link your visits with a random number kept on your device (you choose during setup
and can change each in Options). Visits, play time, progress and features used are counted whatever you choose, without cookies;
Do Not Track and Global Privacy Control turn that off. What is and isn't sent is described in [docs/privacy.md](docs/privacy.md).

## Credits and legal

OpenSinnoh builds on the work of many others, above all the [pret](https://github.com/pret) decompilation
projects and [Pokémon Showdown](https://github.com/smogon/pokemon-showdown); see [CREDITS.md](CREDITS.md). The
licences of the bundled libraries and fonts are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

OpenSinnoh is an unofficial fan project, not affiliated with or endorsed by Nintendo, Game Freak, Creatures or
The Pokémon Company. Pokémon and all related names are trademarks of their respective owners. No ROMs or game
files are provided, and none are in this repository.

OpenSinnoh's code is licensed under the [MIT License](LICENSE).
