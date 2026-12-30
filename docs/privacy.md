# Privacy

Your ROM, its files and your save files never leave your device. The importer in your browser reads the
ROM; the imported data and your saves live in the browser's storage (IndexedDB).

A copy of your Platinum ROM stays there too (the browser's private file storage, about 105 MB), when there is room for it,
so that an update can prepare the game again without asking you for the file. If you add HeartGold or SoulSilver, a copy of that ROM is kept
the same way (about 121 MB). Only the game in your browser reads them: they are never uploaded, and they are in no error
report, no save file and no cache. Delete each in Options › Data (Kept ROM, Kept Johto ROM); deleting the game there
deletes both, and removing the Johto ROM deletes its own.

Two things can be sent, both anonymous and without cookies. The game asks about the first; the second goes on
whatever you answer, and only your browser's Do Not Track or Global Privacy Control turns it off.

| | What | When |
|---|---|---|
| Error reports and a speed summary | what broke, and how fast the game ran | only after you allow them |
| Counts | visits, play time and progress | always, except with Do Not Track or Global Privacy Control on |

## Error reports

The deployed game can send an anonymous report to Sentry when an uncaught error happens. You choose during
the setup before the first main menu; no report is sent before you answer, and you can change it at any time
in Options › Privacy (it applies at once). "Don't allow" stops the reports and the speed summary below, not the
counts.

A report holds the error, where in our code it happened, the app release, the importer and contracts
versions, the ROM's SHA-1 (the public hash of the supported dump), the zone id, the game mode, whether cheats were
ever turned on in the save (yes or no, not which), the script and command ids when the script engine failed, the loop's
speed, and the browser, viewport and device pixel ratio. We add no IP address to it and ask Sentry not to keep one (`sendDefaultPii` is off).

With reports on, the game also sends one summary of its speed per session, after two minutes of play: the kind of
device, who made its graphics chip, the window's size (to 100 pixels) and pixel ratio, the visual style, how long
frames took and how far apart they came, ticks dropped, and how long an import took.

Neither ever holds ROM bytes, a save, the names or paths of your files, screenshots, a name from your save (yours, your
rival's, a Pokémon's, a box's, another trainer's), the name of a mod that does not come with OpenSinnoh, or game
text: these are scrubbed before sending (`packages/app/src/telemetry/scrub.ts`), the
page URL keeps only debug flags, and only our own breadcrumbs are kept. No cookies, no session replay, no
tracing. When the game stops on an error, the crash screen can copy the same scrubbed report for you to send
yourself.

## Counts

Visits, play time and progress are counted anonymously, without cookies (PostHog EU Cloud in cookieless mode,
`packages/app/src/telemetry/analytics.ts` and `site/src/analytics.ts`). The deployed game sends these events and no others:

| Event | When | With it |
|---|---|---|
| `app_open` | the game is opened | |
| `rom_import_start`, `rom_import_done` | a ROM import starts, and finishes | whether it is the HeartGold or SoulSilver add-on (`addon`); how long it took, in five steps (`duration`) |
| `hgss_addon_enabled` | the HeartGold or SoulSilver add-on is added | |
| `game_new`, `game_continue` | a new game, or CONTINUE | |
| `play_heartbeat` | every 5 minutes of play | |
| `milestone` | the number of badges or of Hall of Fame entries changes | both numbers (`badges`, `hall_of_fame`) |
| `demo_start` | the demo starts (the deployed game has no demo) | |

Every event also carries the `site` (game or landing page), the app `version`, the kind of `device` (phone, tablet
or desktop), whether the app is `installed`, the window's size in three steps (`viewport`), the site's address
(`$host`), the browser's own name for itself, its user agent (`$raw_user_agent`), and
its time zone (`$timezone`). From these and your
IP address PostHog makes a code that changes every day, to count visitors; it keeps no IP address and makes no
profile (`$cookieless_mode`, `$process_person_profile`).

The two numbers of `milestone` come from your save. Nothing else from it is counted, no name, and nothing from your ROM.

opensinnoh.com counts three events in the same way: its page views (`$pageview`, with the page's address: `$current_url` and
`$pathname`, without what follows a `?`), and clicks on Play (`play_now_click`) and Discord (`discord_click`). They carry
the same fields, except `installed`.

Nothing is stored in your browser for any of this. With Do Not Track or
Global Privacy Control on, nothing at all is counted.
