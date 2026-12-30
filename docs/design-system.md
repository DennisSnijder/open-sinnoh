# OpenSinnoh UI v0.7

The design system for OpenSinnoh's own screens (Options, the onboarding setup, data and mods, the crash and
update screens, the ROM page, later mod tooling) and for opensinnoh.com. v0.7 is the Distortion merge: the
Distortion look laid over v0.6's rules (`docs/decisions.md`, 2026-10-18). This page is the implementation spec.

Code: `packages/ui` (`@opensinnoh/ui`). Gallery: `?ui-gallery` in a dev build (`packages/app/src/ui-gallery.ts`),
checked by `tests/browser/ui-gallery.spec.ts`. Website: `site/` (opensinnoh.com), which renders the builders at build
time (`site/prerender.ts`) and adds only its layout and the device bezels.

## The screen's owner

- **Whatever the game draws stays the game's.** The field message box, battle text, the game's menus, the title
  main menu and every screen that recreates the DS (battle, bag, party, summary, Pokédex, PC, naming, the intro)
  are drawn by the engine from the ROM's art and font. In that drawing this system has no place: no `os-` class, no
  token, no web font there (Pokemon DP Pro or otherwise).
- **The player may pick.** Options › Device › Menus (Original by default, `lantern-nds:menu-style`, also a setup
  question) offers a second drawing of a recreated screen in this system: the Modern menus, the party, the bag,
  the summary, the PC and the Pokédex. It reads the same app view, adds no state and keeps the ROM's sprites and icons; replays and saves never read
  it. Original stays exactly as it is. Battle, the field and message boxes outside these screens stay ROM-drawn.
- **The shell over the game** (the touch controls, the corner buttons, the toasts and notices) is ours, not the DS's: this
  system draws it, in the player's theme.
- **OpenSinnoh's own screens** (Options, the setup, the crash and update screens, the ROM page) use this system
  throughout, their dialogs included, even when opened mid-game.

## Tokens

- One source: `packages/ui/src/tokens.json`. `tokens.ts` generates the CSS custom properties
  (`installUi()` adds them to the page): `--os-<token>`, dark on `:root`, light under
  `prefers-color-scheme: light` and `[data-theme="light"]`; `data-theme` on any element forces its subtree.
  Never write a colour literal in a component.
- **Dark follows the system, with an override:** Options › Device › Theme (Auto, Dark, Light), stored in
  `lantern-nds:theme` (`setThemeMode`; the key keeps its pre-rename name). Dark is the Distortion look (dark face, near-black rim, teal ring, gold);
  light is warm paper that keeps the rim, the ring and an amber accent.
- Groups: base (bg, field, dot, ink, muted, ink-off, line), window (face, face-alt, halo, rim, ring, inner, edge,
  ink-shadow, shadow, sel, sel-line, accent, on-accent, action, on-action, scrim), state (danger, ok), tones, and
  HP, effectiveness, type and status. Derived per theme: the window frames (`--os-frame-<name>`), the button skins
  (`--os-ctl`, `-hover`, `-down`, `-primary`, `-primary-down`, `-danger`, `-danger-down`, `-off`), the title-tab
  skins (`--os-tab-<tone>`) and the banner fill.
- **Colour by meaning only.** A tone answers "what is this window about": world, team, items, system, danger.
  A tone appears only on a title tab. Gold (`accent`) is the ▶ cursor, the chosen value, focus and the active tab;
  teal (`action`) fills the primary button; danger is destructive actions and errors only. HP, type, status and
  effectiveness colours appear only in their own bars and chips, always with words or numbers.

## Units, pixels and type

- **Dot:** one dot is 2 CSS px. Lengths are named in dots (`--os-d1` = 2 px … `--os-d16` = 32 px). Spacing is
  4, 8, 12, 16, 24, 32, 48, 64 px; exceptions 2 (one dot: rims, hairlines, the focus ring), 10 (the Distortion
  border) and 44 (touch target).
- **Whole pixels:** frames, tabs, icons and controls land on whole CSS pixels. Windows centre with
  `round(down, …, 1px)` and snap their size to 2 px; `snapPixels(root)` moves any fractional remainder with
  `translate` after layout (it waits for opening animations).
- **Type:**
  - Pixelify Sans 500 at 20/24 is the pixel face: titles, tabs, row labels, values, buttons, message-style text.
    Titles are 32/40 (`pixelTitle`), the wordmark and landing headline 700 at 64/72 and 40/48. Titles are live
    text (selectable, read aloud, scaled with zoom). On a window face pixel text carries the 1-dot shadow
    (`--os-tsd`). Ligatures are off: Pixelify's "fi" reads as an A.
    Its 5, 2, 8, B and Z read as one another, so `--os-font-px` takes the digits, B and Z from Silkscreen
    (`fonts.css`, 'OpenSinnoh Digits'). Use the variable, never the family name.
  - Silkscreen 16/20 is for numbers, counts and steps (`.os-num`, counters, badges).
  - Figtree is the reading face: 14/20 body, 16/24 lead, 12/16 small. JetBrains Mono 12/16 for crash details and
    hashes.
  - Each face's own size is a token: `font: var(--os-type-px)`, `-num`, `-body` and `-mono` (os.css). Write a size only
    where it differs.
- **Fonts are self-hosted** from `@fontsource` (latin subsets), no CDN. Pixelify Sans (Stefie Justprince),
  Silkscreen (Jason Kottke), Figtree (Erik Kennedy) and JetBrains Mono (JetBrains) are all under the SIL Open Font
  License 1.1 (OFL): free to use, bundle and ship with the app and the website; the font files are not sold on
  their own and keep their licence and copyright notices (in the `@fontsource` packages).

## Frames

- **Distortion** (default): a 1-dot halo, a 1-dot near-black rim, a 2-dot teal ring, a 1-dot inner line, then the
  face; corners cut by one dot. **Slim**: halo and rim only (the description box, toasts). **Drop**: Distortion with
  a hard 2-dot shadow down and right. **Control**: buttons and title tabs, fixed (a 1-dot edge, and on buttons a
  1-dot shade that a press takes away).
- `.os-win` is Distortion; `data-frame` on a window or `data-os-frame` on an ancestor picks another. The player
  picks with Options › Device › Windows (`lantern-nds:ui-frame`, `setFrameMode`; a pre-rename key); the game's FRAME option is the
  ROM's message box and is separate.
- The window's name is a **title tab** on its top edge, filled with its tone (`titleTab`). Sections inside a window
  are split by 2-px dividers, never nested frames. Below a 480-px container (`.os-screen`) a panel goes full bleed,
  drops its frame, and its tab becomes the top bar.
- **The field** (`.os-field`): a quiet dot grid behind our windows when no game is drawn (the setup, the ROM page).

## Brand

The mark and the wordmark (`docs/decisions.md`, 2026-10-18) are original pixel art
in `packages/ui/src/brand.ts` (rect lists, the one source), drawn by `logo` and `wordmark` in `components.ts` as
inline SVG.

- **Mark or wordmark, never the two side by side.** Where the whole name shows (the title screen, the ROM
  page, the setup, the link card), the wordmark stands alone; where there is no room for it (favicons, app icons,
  small spots), the mark alone. There is no lockup.
- **Mark:** "OS" (gold O, paper S) in a Distortion window with a gold title tab, on a 32-px grid; at 32, 64, 96 px …
  Below 32 px, the 16-px Window cut (same letters and colours, a teal title strip). Its halo follows the background
  (`--os-halo`); every other colour is a fixed token (the `brand` group adds the tab's shade and the strip).
- **Wordmark:** our pixel "OpenSinnoh" (58 × 11 at ×1, cap 8, 2-px stems) with the O and the S in gold, the ink and
  its 1-pixel shadow from the theme. Never typed in a font. Over art it takes the dark theme (`data-theme="dark"`)
  and, if it needs a backing, the `scrim` token faded out at the edges.
- **Clear space:** the mark 4 mark pixels all round, the wordmark 2 glyph pixels. **Minimum:** the 16-px mark; the
  wordmark ×1.
- **Scaling:** whole scales only, nearest neighbour. Never blur, rotate, outline or recolour outside the tokens.
- **Motion:** stepped on the 30 Hz frame, plain CSS `steps()` (`.os-brand.anim`), nothing per frame; reduced motion
  shows the static frame. The mark: 48 frames (the window opens from the middle out, the ring and face follow, the
  tab pops up, the O then the S type in row by row, a gold cursor blinks), then a quiet idle (the cursor blinks
  three times every 6 s). The wordmark: 32 frames, the gold O and S land first, then the other letters type in left
  to right (`WORDMARK_LETTERS`). The wordmark's intro plays on the title screen, the ROM page and as the setup starts.
- **Where:** the website, the app shell and our own screens (the ROM page, the setup), and the title screen's overlay
  (ours: it replaces the game's logo over the game's scene, with PRESS START in Pixelify Sans) and the credits' closing
  card (static). **Never inside a screen the game draws.**
- **The splash** (index.html, before any script): the wordmark ×4 over a busy `.os-prog` that names the start's
  phase, on `bg`; it fades out over the title's fade in.
- **Static files:** `pnpm brand:assets` (`tools/brand-assets.ts`) writes the favicons (16-px cut, 32, an SVG that
  holds both), the Apple touch icon, the manifest icons (192, 512, a maskable 512 inside the safe circle) and the
  1200 × 630 link card (the wordmark over the tagline) into `public/`; the site's card (`site/public`) puts the wordmark,
  the Beta badge and one line over a gameplay frame from `site/shots` (the landing page's screenshot exception). Rerun it when the art changes; the files are
  committed.

## Icons

60 original 16 × 16 icons in `packages/ui/src/icons.ts`, each with its meaning (`m`): solid silhouettes with
1-pixel cut-outs, `currentColor`, ×1 or ×2. Ink or muted only, never a tone; the ▶ `cursor` is the accent.
The clock has an open face and hands, the coin an edge-on rim and inset stamp, and Normal a hollow diamond, so their silhouettes differ at 16 px.
Always beside a label; an icon-only button has an accessible name and a tooltip. Use an icon only for its meaning.

## Components (`packages/ui/src/components.ts`)

| Component | Use | Don't |
|---|---|---|
| `button` | one primary (teal) per window; verbs; `danger` (danger text) or `solid-danger` only for destructive actions, which confirm; disabled stays focusable and says why | two primaries; danger without a confirm |
| `iconButton` | repeated, well-known actions, with a tooltip | unique actions; essential info in the tooltip |
| `toggle` | on/off that applies at once, or once its question is answered (a mod that comes with OpenSinnoh); the value is written next to it. Every ON/OFF row in Options is one, the DS's too. The word keeps the longer one's width, so the switch stays put | settings that need a Save; ON and OFF as two words to pick from |
| `pick` | a few short values, all inline; the chosen one in gold with a 1-dot underline and the row's one focus stop, left and right choose the one beside it (`keyboard: false` where the screen steps values with its own keys, as Options does) | long lists |
| `cycle` | ◀ value ▶ for 2 to 5 short values (the value in gold), as wide as the longest, so the arrows stay put | long names (use `select`) |
| `slider` | levels of 10 steps or fewer, one cell a step, number shown; a tap picks a cell and a drag follows the finger | fine-grained values |
| `textInput` | label above, help or error below; validate on blur and submit | placeholder as label |
| `select` | long or unknown-length lists, ≤ 6 rows visible; a modal bottom sheet below a 480-px container, a popover above it | fewer than 3 options |
| `rail` | more than five choices of one kind (the bag's pockets), upright beside a list; a strip with the chosen label on a phone; focus reveals its tab | up to five choices (use `tabs`) |
| `tabs` | underline tabs on our screens, ≤ 5; when they overflow they first stand closer (3 px beside each name), then scroll with edge fades and 44-px arrows; focus reveals its tab | nested tabs |
| `row` | the ▶, label, description, one control; where that is a button its state may stand beside it as muted text (an installed mod: "ON" and MANAGE), never as the button's word; the cursor row (`is-cursor` or focus) | several focus stops in a row |
| `.os-item` | a selectable row with parts of its own (a game list), the same selection model; its columns are the screen's | settings (use `row`) |
| `hpBar` | HP as a bar in its band's colour with the numbers | anything but HP |
| `statusChip` | a status colour with its word, on our own screens; the Modern party shows the ROM's status picture instead | status by colour alone; a game word typed into source |
| `genderMark` | ♂ or ♀ as an icon beside a name (no web font here has them) | the characters themselves |
| `choices` | the answers to one question, all visible, each with a button's face and a line under its name (the setup) | more than 4 answers; settings that stay (use a row) |
| `filePicker` | a file from the device: `drop` the big target with a dotted border (`.over` while a file is dragged over the page); with `action` it is the window's primary: the label is a 32-px question (24 on a phone) and the words stand on a teal button face, drawn, the box staying the one control; `quiet` a secondary pick | a hidden input with a fake button |
| `titleTab` | one per window: its name on the top edge in the tone, an on-tone icon, an optional end (a step count); `bar` across the top (a sheet) | tone on icons, frames or text |
| `pixelTitle` | a live pixel title: 32 (screens), 40 and 64 (wordmark) | big pixel text by font size elsewhere |
| `typeText` | message-style text typed at the game's Text speed (3, 2, 1 frames a character), instant with reduced motion; the whole text is there for assistive tech at once | essential text that only exists typed |
| `footer`, `backButton` | the footer of a full screen: Back, with a line (a result) or nothing (on a phone Options puts it in the header) | key hints or key caps (not part of the system) |
| `toast`, `showToast` | success and neutral results, one at a time | errors; stacking |
| `banner` | errors, inline at the top of the window body: what happened, what is safe, one action; `tone: 'info'` for a calm notice (why this screen, what is safe), in the ring's teal | toasts for errors; danger for a notice |
| `dialog`, `sheet` | confirming destructive actions (opens on the safe answer): a short title, what it means, what is lost as a line of its own (`loss`), and two buttons that name what they do ("Turn off", "Keep it on"; never Yes and No); secondary flows on a phone; what can be done with one row (a mod: up to 4 actions, the dangerous one last) | more than 2 answers to a question |
| `progress` | cells and a percentage, or a busy block, always with words | spinners |

## Selection, density, phone and motion

- **One selection model.** The cursor row is a `sel` fill, a 1-dot `sel-line` and the gold ▶. The chosen value is
  gold with an underline, tabs are gold with a 2-dot bar. No state relies on colour alone.
- **Density** is global (`:root[data-density]`): a key or gamepad switches to d-pad (36 to 40-px controls, 44-px
  rows, descriptions in the description box), a touch to touch (44-px controls, 64-px rows, descriptions inline;
  the box shows only a result, `is-status`). A mouse never switches; the row it points at has its description in the box.
- **No key hints.** Screens show no key caps or key lists: the cursor and real controls say what to do. The one
  exception is a sentence as a toast, to a player who is stuck without a key: the keyboard's in a new game's first
  minutes and on an empty naming screen (`key-hint.ts`, gone once the key is used), a sign's and the Underground radar's (`ui/index.ts`),
  and the right button once after a message of the ROM's that names the DS's (`messageHint`: "Hold X to run").
- **Focus.** One mark per place. A screen's cursor (the ▶ row, the tab fill and underline, an outlined button) is
  the mark; focus that follows the cursor draws no second ring. Any other control gets the 2-px gold ring with a
  2-px offset, never clipped; on a sheet's title bar, an on-tone backing keeps the ring at 3:1. Focus a gamepad
  moves always shows that ring (`:root[data-pad-focus]`, set by the app's `pad-nav.ts`), even after a click, when a
  browser would not count it as focus-visible.
- **Phone:** the breakpoint is a 480-px container, not the viewport. Dots stay 2 px (no fractional dots).
- **A settings list on a phone** (Options, upright or on its side: a room up to 480 px wide or under 480 px high) is a
  list to scan: one line a row (44 px, 48 with a button), the control beside its label and under it only where the two do
  not fit, the chosen row's description in the box under the list, in Figtree and at once, by touch too. Back stands at
  the end of the header, not in a footer; on its side the title, the tabs and Back share one row, and from 720 px the
  rows take two columns. A tap never moves the list under the finger, and no control size changes the header's rows.
  The one exception to one line: a row whose name says nothing by itself (OpenSinnoh's Extra adventures) keeps what it is
  under its label at every size (`Setting.told`), and the box says something else.
- **Window size:** a window of a few controls stays capped near 600 × 424 (`.os-panel`). A list window sizes by the
  room: Options is 720 × 720 at most up to a 1120-px container; from there 1240 × 760 with two columns of rows and the
  description box beside Back; from 1800 px 1440 × 840 or 60 % of the room, whichever is larger, with 48-px rows.
  Rows stand under group headings (the muted pixel label over a 2-px divider, in line with the row labels). A group
  stays whole in its column and the columns balance. The cursor reads down the first column, then the second; left
  and right keep changing the value, and move across only where a row has no value to change.
- **The shell** (`packages/app/src/style.css`): touch controls and corner buttons in the Control frame, the face at 62 %
  over the field (86 % for the corner buttons) and solid on the portrait strip, the edge in ink so it reads on any
  field. Pressed is the `sel` fill with a gold edge and glyph and no shade; on (fast-forward, fullscreen) is gold.
  Glyphs grow by whole steps with the Control size: arrows by 16 px, letters by 8. Toasts are Slim, under the corner row,
  with the check only for a success.
- **The stage** (the Modern menus, `modern.ts` and `modern.css`): a full-bleed composition instead of one capped window.
  The field stays behind it under a veil (`field` at 82 %). The list stands in a window with the title tab and the
  footer; what is under the cursor stands on the open stage at the largest whole scale that fits, on a slim plate with
  its name; its facts have a window beside it (under it on a tablet). An action window takes the plate's place. Windows
  keep 24 px from the room's edge and 16 px from each other, and the top 60 px where the app's corner buttons are stay
  free. A phone has no veil and no frames: one `face` from edge to edge, the title as a bar.
- **Photo mode** (`packages/app/src/photo/`): the picture is the page. One window of one row, 768 px at most, stands at its
  foot (a sheet without a frame on an upright phone) and goes away while the camera moves; how the camera moves is a sentence as a toast.
- **A list that goes on fades** over 32 px at that edge (`scrolls()`: the Modern menus, Options' pages and every sheet), and the cursor's row stays clear of
  the fade. Nothing is cut without an ellipsis.
- **Motion** steps on the game's 30 Hz frame (`--os-f`, 33.3 ms): windows open in 4 frames (`.os-enter`), sheets
  in 6, toasts 6 in, 80 held, 4 out; a press drops a button one dot. Hover and cursor moves are instant. Reduced
  motion makes everything instant and nothing loops.

## Words

Our own words (`packages/app/src/strings/en.ts` and `de.ts`, the website): one word for one thing.
`strings.test.ts` checks the ones that slipped before.

| Thing | English | German |
| --- | --- | --- |
| What you hold (never gamepad or pad) | controller | Controller, Controller-Taste |
| Keeping the game | save | sichern (the game's menu word; `speichern` is for photos, settings and data) |
| The kept game, the one before it | save, earlier save | Spielstand, früherer Stand |
| Giving the ROM file again | add your ROM again | ROM neu hinzufügen (in a sentence: füge dein ROM noch einmal hinzu) |
| Switching a mod or an option | turn on, turn off; it is on, it is off | einschalten, ausschalten; an, aus |
| A new version | update | Update (the thing), aktualisieren (the act) |
| The way to an option | Options › Data › Import save | Optionen › Daten › Spielstand importieren |

- A row, a section or a tab is named as it shows (sentence case, whatever the case of its string); a value or a button
  shown in capitals (AUTO, KEEP DATA) and the ROM's menu entries (CONTINUE, NEW GAME) keep theirs.
- Names that count more than one get the plural in the whole sentence (a `many` argument), not only in the first verb.
- German says "du" and uses the short imperative where one says it (drück, tipp, versuch, geh, such, probier, spiel, zieh,
  grab) and the -e elsewhere (wähle, öffne, lade, füge hinzu, sichere).

## Review checklist

Contrast ≥ 4.5 for text (3 for parts) in both themes; touch targets ≥ 44 px on touch; visible focus (the cursor's
mark or the ring, never both, never clipped); pixel art on whole pixels; tones by meaning only; no restyled ROM
window or game text.
