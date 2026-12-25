# opensinnoh.com

The landing page: one static page built with Vite on OpenSinnoh UI (`@opensinnoh/ui`). The game itself is
`play.opensinnoh.com` (the app at the repository root).

```sh
pnpm site:dev      # http://localhost:5180
pnpm site:build    # site/dist
pnpm site:preview  # the build, http://localhost:5181
```

- `index.html` is the page. `<!--wordmark-->`, `<!--logo:N-->` and `<!--icon:name-->` are filled at build time by
  `prerender.ts`, which runs the design system's own `wordmark`, `logo` and `icon` builders (`<!--discord-->` is Discord's
  logo mark, kept there as a third-party mark, not in the pixel icon set); the token sheet and the
  device bezels come from `tokensCss` and `nineSlice` as the CSS module `virtual:os-tokens.css`.
- `src/site.css` lays the page out; colours, frames, buttons, title tabs and rows are the design system's.
- `src/main.ts` is the only script (about 3 kB gzip): the theme pick, the gameplay video's play and pause, the DS and Cinematic comparison, the
  whole-pixel snap, and `src/analytics.ts`: anonymous, cookieless visit counting with PostHog EU (the page view,
  Play now, Discord; only on opensinnoh.com, nothing under Do Not Track or Global Privacy Control).
- `public/`: the favicons and the link card (a gameplay frame, see Screenshots), written by `pnpm brand:assets` (`tools/brand-assets.ts`).
- Checked by `tests/browser/site.spec.ts` (`pnpm test:browser tests/browser/site.spec.ts --project=desktop`). In WebKit at a
  phone size: `pnpm exec playwright install webkit` once, then `OPENSINNOH_TEST_WEBKIT=1 pnpm test:browser tests/browser/site.spec.ts --project=site-webkit`.

## Screenshots

The page shows a few screenshots of the game. This is the one exception to the rule against screenshots of ROM
content in the repository (`docs/decisions.md`, 2026-10-18, "Landing page may show game screenshots"). They were
captured from OpenSinnoh running on legally dumped ROMs, compressed for the web, and live only here in
`site/shots/`. No extracted asset files, no audio, no ROM data, never a ROM.

Captured 2026-12-25 from v0.27.0-beta (the four marked "October" are from 2026-10-18; those screens have not changed)
with temporary Playwright scripts against a local build, in replay mode (seed 1), the HUD buttons hidden on the desktop
captures. Desktop stills are 1280 × 720 at DPR 2, scaled down to WebP (quality 76 to 84). "Cinematic" is VISUAL STYLE
Cinematic, "angled" the ANGLED CAMERA (`openSinnohEnhanced('cinematic,follow')`; `'follow'` is the DS look with that camera).
Followers are Platinum's own walking sets.

| File | Source scene | Capture |
|---|---|---|
| `montage.webm` (1.41 MB), `montage.mp4` (1.46 MB) | The hero video, 15.7 s, 7 cuts, no audio (cuts below) | 1280 × 720, one frame per game tick on a held clock, 30 fps |
| `montage-poster.webp` | The video's first street in Cinematic: Jubilife City, 21:00, Piplup following | the recording's frame 4, 1280 wide |
| `phone.webp` | Route 202 on a phone at 10:00, Turtwig following, the DS look, the touch controls | phone 390 × 844 DPR 3, → 390 wide |
| `look-city-ds.webp`, `look-city-cin.webp` | Jubilife City (warp 173, 751, two steps up) at 21:00, Piplup following; the DS look and Cinematic, both angled, the clock held between the two | → 1280 wide |
| `look-harbour-ds.webp`, `look-harbour-cin.webp` | Canalave City (warp 42, 751, up) at 20:30, Empoleon following; as above | → 1280 wide |
| `look-woods-ds.webp`, `look-woods-cin.webp` | Eterna Forest (warp 26, 80, up) at 12:00, Turtwig following; as above | → 1280 wide |
| `spear-pillar.webp` (October) | Spear Pillar: Giratina's shadow over Dialga and Palkia (story replay `m5-spear-pillar-barry`) | → 640 wide |
| `distortion.webp` | Distortion World B1F, the jump onto the west wall (replay `dw-b1f`, then left) | → 640 wide |
| `battle.webp` (October) | The battle with Giratina (replay `dw-giratina-room`) | crop 1600 × 900, → 640 wide |
| `league.webp` | The Pokémon League's doors (warp 847, 560) | → 640 wide |
| `menu-original.webp`, `menu-modern.webp` | One party of six in Options › Device › Menus Original and Modern, in normal play | Original cropped to the DS screen, → 800 wide; Modern → 960 wide |
| `contest.webp` | The Dance Competition, the dancers in their outfits (replay `sys-contest-normal-cool`, into the song) | → 640 wide |
| `frontier.webp` (October) | Palmer's Frontier Brain cut-in at the Battle Tower (replay `sys-tower-palmer`) | crop 1792 × 1008 at 384, 216, → 640 wide |
| `underground.webp` | A leaf trap in the Underground (replay `sys-underground-trap`) | → 640 wide |
| `game-corner.webp` (October) | A Game Corner slot machine in a bonus round (replay `sys-game-corner-slots`) | → 640 wide |
| `johto.webp` | The Lake of Rage in the Johto expansion (HeartGold (US) add-on; warp 525, 74, surfing), Cinematic, angled | → 640 wide |
| `aurora-lamp.webp` | Aurora Isle, the lamp lit (`ISLE_LIT` 63, 50) at 22:00, Cinematic. The island is our own art; the player and the interface are the game's | → 1280 wide |
| `aurora-pier.webp`, `aurora-cave.webp`, `aurora-dark.webp` | Aurora Isle: the landing by day (`ISLE_LIT` 65, 83), the ice cave (`CAVE` 24, 8), the lighthouse before the quest (`ISLE` 63, 50, 22:00), Cinematic | → 640 wide |

The video's cuts, in order (the last cuts back to the first when it loops):

| # | Time | Place | Look |
|---|---|---|---|
| 1 | 0.0–3.3 s | Jubilife City at 21:00, walking up the street with Piplup; a line wipes from the DS look to Cinematic (0.8–1.9 s, two recordings of the same steps) | DS, then Cinematic; angled |
| 2 | 3.3–4.9 s | Route 202 by day, over the ledge with Turtwig | DS |
| 3 | 4.9–7.0 s | Cynthia's VS cut-in in the Champion's room | DS |
| 4 | 7.0–8.9 s | Infernape's Flamethrower in that battle | DS |
| 5 | 8.9–10.5 s | Eterna Forest at noon with Turtwig | Cinematic, angled |
| 6 | 10.5–12.5 s | Distortion World B1F, the camera turns and the player jumps onto a wall | DS |
| 7 | 12.5–15.7 s | Aurora Isle at night, up the stairs to the lit lighthouse | Cinematic |

`public/og-image.png`, the link card, is `montage-poster.webp` at ×1 (cropped to 1200 × 630 from x 0, y 40) under our
wordmark, Beta badge and line, written by `pnpm brand:assets` (it needs `pngquant`: `brew install pngquant`). The
favicons are our own art, not game content. The app's card (`public/og-image.png` at the repository root) stays brand
only.

## Deploying on Vercel

The page is its own Vercel project, separate from the game's.

1. **New project.** In Vercel, Add New → Project, and import the repository.
2. **Root Directory:** `site`. Keep "Include files outside the root directory in the Build Step" on: the page
   imports `packages/ui`.
3. **Build settings** (also in `site/vercel.json`, so the defaults are right):
   - Framework preset: Vite
   - Install command: `pnpm install --frozen-lockfile`
   - Build command: `pnpm build`
   - Output directory: `dist`
   - Node.js version: 24.x (from `site/package.json`)
4. **Optional, fewer builds:** Settings → Git → Ignored Build Step, "Run my custom command":
   `git diff --quiet HEAD^ HEAD -- site packages/ui pnpm-lock.yaml` (builds only when the page or the design
   system changed).
5. **Domains.** In the project, Settings → Domains:
   - add `opensinnoh.com` (production);
   - add `www.opensinnoh.com` and set it to redirect to `opensinnoh.com` (308).

   The DNS records stay as Vercel shows them (an A record for the apex, a CNAME for `www`).
6. **Check:** open `https://opensinnoh.com`, follow "Play now" to `https://play.opensinnoh.com`, and paste the
   URL into a link preview (the card is `https://opensinnoh.com/og-image.png`).
