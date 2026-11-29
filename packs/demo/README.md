# The Lantern of Mossbrook (the OpenSinnoh demo)

A short original adventure, about ten minutes long, that plays in OpenSinnoh without a ROM. It is a base pack
(`demo`), like the fixture, and everything in it is our own: the maps, models and textures, the people and
creatures, the music, sounds and words. MIT, as the rest of the repository.

Tonight is the Lantern Festival in Mossbrook, but the old lantern in the square stayed dark. Warden Ilse gives you a
companion (Mosslet, Emberkit or Dripling) and sends you north along Windmeadow Path, past a scout who wants a battle,
to the Glimmer Grove. There Wickwing, the lantern moth who guards the grove, tests you. Catch it or win, and it leaves
a spark: bring it home and the lantern lights, and the festival begins.

What it shows of the engine: its own title, a new game in the player's room, warps and doors, NPCs who walk, wander
and say different things by day and by night, tall grass and wild battles (Glimmits come out after dark), a trainer
who spots you, the starter choice, a following creature, a static encounter with set moves and its own music, a
camera region over the grove's clearing, the day and night light, a zone's `altMusic` once the lantern is lit, the
inn's healing and shop, the PC, and the start menu's objective.

- **Made by** `tools/demo/build-demo-pack.ts` (`pnpm demo`): `data.json` and every file under `models/`, `textures/`,
  `sprites/`, `pokemon/`, `battle/`, `sound/`, `ui2d/` and `fonts/`. The maps are painted on a small tile canvas
  (`tools/demo/tiles.ts`, `maps.ts`); the music is written note by note (`music.ts`).
- **Scripts** are TypeScript in `scripts/`, built to `scripts.ir` by `pnpm opensinnoh build packs/demo`.
- **Replays** in `replays/` play it from the new game to the lit lantern (`pnpm test:replays`).
- **Play it** with `pnpm opensinnoh dev packs/demo` and the link it prints.
- **One language** (English), as packs are today; the text is in `tools/demo/story.ts`.
