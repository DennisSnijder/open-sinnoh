# Translating OpenSinnoh's own words

The game's text is the ROM's. What OpenSinnoh says itself has one file per language in four places, all typed against the
English one:

| File | What | Shown |
| --- | --- | --- |
| `packages/app/src/strings/<language>.ts` | the shell: the ROM page, the setup, Options, saves, mods, crash screens, screen-reader names | in OpenSinnoh's own fonts; a chunk of its own, loaded when the language is spoken |
| `packages/game/src/own-words/<language>.ts` | our texts in the game's screens: the objectives, the modern options, the summary's stats | in the ROM's font, in the DS's windows |
| `packages/game/src/johto-words/<language>.ts` | what we wrote for Johto (`packs/johto`'s texts, and its objectives with that ROM's names) | in Johto, when the player's HeartGold or SoulSilver speaks the language |
| `packages/menus/src/own-words/<language>.ts` | the gift-code prompt, our credits card, the Wonder Cards | in the ROM's font, in the DS's windows |

- **An unfinished language** has the type `Partly<…>`: what it lacks is said in English (`orEnglish` in
  `packages/core/src/own-words.ts`, the only fallback there is). `pnpm words` counts what is missing, `pnpm words fr` lists it with the
  English. Once nothing is missing, give the table the whole type (`Strings`, `OwnWords`, `MenuWords`), as `de.ts` has: a
  new English string is then a type error until it is translated.
- **Use the game's own words** for its things: towns, people, items, menus and buttons are called what the ROM of that
  language calls them.
- **Korean** puts particles behind names by their last letter: `{var 0 2}` in the DS windows (contracts `PARTICLE`: 1 은/는, 2 을/를,
  3 이/가, 4 와/과 …), the `josa` helpers at the top of `packages/app/src/strings/ko.ts` for the shell.
- **Keep** the keys, the functions and their arguments, `{var 0}`, and the line breaks (`\n`) of texts that are drawn in a DS
  window. ROM, HGSS, EV and IV stay in capitals; labels in capitals are shown in sentence case (`labelCase`).
- **Check** with `pnpm typecheck`, `pnpm vitest run packages/app/src/strings packages/game/src/own-records.test.ts` and
  `pnpm test:browser tests/browser/language-fit.spec.ts`, which opens our screens in each language on a small phone and a
  desktop and names every text that is cut off or runs out of its button.

**A new language of the game** needs its files here, a line in each `index.ts` and in `strings/all.ts`, its build in
`packages/nds/src/supported-roms.ts` with a layout (`pnpm relocate`; HeartGold and SoulSilver: docs/research/hgss-roms.md), and its order in `packages/services/src/language.ts`.

**A build that is not finished** (Japanese and Korean, to be decided on) has `preview: true` there: the file check refuses it in today's words,
`?preview` in the address lets it through. Remove the mark when the language is ready, and take the language out of `UNWRITTEN`
(`packages/app/src/strings/index.ts`) once it has words of its own (both have).

**Japanese** is written two ways. What the ROM's font draws (`packages/game`, `packages/menus`, Rowan's questions) is kana with
`　` between words, `－` for the long mark and full-width digits: the font has no kanji (own-records.test.ts checks the letters).
OpenSinnoh's own screens are normal Japanese, です・ます.
