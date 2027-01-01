# Privacy

Your ROM, its files and your save files never leave your device. The importer in your browser reads the
ROM; the imported data and your saves live in the browser's storage (IndexedDB).

A copy of your Platinum ROM stays there too (the browser's private file storage, about 105 MB), when there is room for it,
so that an update can prepare the game again without asking you for the file. If you add HeartGold or SoulSilver, a copy of that ROM is kept
the same way (about 121 MB). Only the game in your browser reads them: they are never uploaded, and they are in no error
report, no save file and no cache. Delete each in Options › Data (Kept ROM, Kept Johto ROM); deleting the game there
deletes both, and removing the Johto ROM deletes its own.

Two things can be sent, and with your permission the second can be linked over time. The game asks about the reports and the
links with one question, and Options › Privacy has a switch for each. The counts go on whatever you answer, and only your
browser's Do Not Track or Global Privacy Control turns them off.

| | What | When |
|---|---|---|
| Error reports and a speed summary | what broke, and how fast the game ran | only after you allow them |
| Counts | visits, play time, progress and features used, without cookies | always, except with Do Not Track or Global Privacy Control on |
| Linked visits | the same counts of the game, with a random number that stays the same | only after you allow them, and not with Do Not Track or Global Privacy Control on |

## Error reports

The deployed game can send an anonymous report to Sentry when an uncaught error happens. You choose during
the setup before the first main menu; no report is sent before you answer, and you can change it at any time
in Options › Privacy (it applies at once). "Don't allow" stops the reports, the speed summary below and the links between
visits, not the counts.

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

Visits, play time, progress and features used are counted: anonymously and without cookies, unless you allowed your visits
to be linked (below). The counts go through our own
address (`/counts` on this site and in the game), which passes them on to PostHog (EU Cloud). Your
browser sends them to us, not to PostHog, but PostHog is who receives them, together with your IP address, and it makes
the numbers. The code is `packages/ui/src/counts.ts`, `packages/app/src/telemetry/analytics.ts` and
`site/src/analytics.ts`.

The deployed game sends these events and no others:

| Event | When | With it |
|---|---|---|
| `$pageview`, `app_open` | the game is opened (two names for the same moment, for two of PostHog's screens) | where you came from: the other site's name, such as www.reddit.com, never the page's full address (`$referring_domain`), and the campaign named in one of our own links (`utm_source`, `utm_campaign`); `$pageview` also has the game's address without what follows a ? (`$current_url`, `$pathname`) |
| `rom_page_view` | the page that asks for a ROM is shown | whether this browser already has a game or a save (`returning`) |
| `rom_refused` | a file you chose cannot be used | why, one of eleven words such as "archive" or "other_language" (`reason`); whether it was given for Johto (`addon`); `returning` |
| `rom_import_start`, `rom_import_done` | a ROM import starts, and finishes | whether it is the HeartGold or SoulSilver add-on (`addon`); `returning`; how long it took, in five steps (`duration`) |
| `rom_import_failed` | an import stops | why, one of eight words such as "no_space" or "damaged" (`reason`); `addon`; `returning` |
| `hgss_addon_enabled` | the HeartGold or SoulSilver add-on is added | |
| `visits_linked` | you allowed your visits to be linked | |
| `setup_answered` | you answered how the game should look | the look (`visual_style`), whether the camera is angled (`angled_camera`), the menus (`menu_style`) |
| `game_new` | a new game | whether it is the first in this browser (`first`) |
| `game_continue` | CONTINUE | your number of badges (`badges`) and Hall of Fame entries (`hall_of_fame`), how far the save is (`step`, `step_number`), its play time in nine steps (`play_time`), and how long ago it was saved, in five steps from "today" to "longer" (`last_saved`) |
| `play_heartbeat` | every 5 minutes of play | `badges`, `hall_of_fame`, `step` and `step_number` as above; `visual_style`, `menu_style`; whether the game was sped up in those minutes (`speed_up`); which of the adventures that come with OpenSinnoh are on (`adventures`) |
| `milestone` | you pass a step, or the number of badges or Hall of Fame entries changes | `badges`, `hall_of_fame`, `step`, `step_number`, `play_time`; with the first step, which of the three first Pokémon you took (`starter`) |
| `feature_used` | the first time in a visit that you use one of these: a cheat, a save exported or imported (ours or a cartridge's), photo mode, an adventure that comes with OpenSinnoh turned on, a game in another language in place of the one you had, the app installed | which one (`feature`), and which cheat, adventure or language (`detail`) |
| `demo_start` | the demo starts (the deployed game has no demo) | |

A step is one of 25 points in the story, the same for everyone: the first Pokémon, the Pokédex, each of the eight badges, Valley
Windworks, Team Galactic's headquarters, Spear Pillar, the Distortion World, Victory Road, the Hall of Fame, the Battle Zone, the
National Pokédex, Stark Mountain, the first Battle Points, Johto, and Johto's first, third, fifth and eighth badge.

These come from your save, and nothing else from it is counted: the number of badges and Hall of Fame entries, the step it has
reached, its play time and when it was last written (both in the coarse steps above), the first Pokémon, and which cheats are on.
Never a name, where you are in the game, your team, or any of the game's text; nothing from your ROM but its language; never a
file's name or a ROM's checksum; and a mod that does not come with OpenSinnoh is not counted, not even that you have one.

opensinnoh.com counts five events in the same way: its page views (`$pageview`, as above), clicks on Play (`play_now_click`), Discord
(`discord_click`) and GitHub (`github_click`), and that you started the video (`video_play`).

Every event also carries the `site` (game or landing page), the app `version`, the kind of `device` (phone, tablet
or desktop), the window's size in three steps (`viewport`), the browser and its main version (`$browser`,
`$browser_version`), the system (`$os`), the site's address (`$host`), the browser's own name for itself, its user agent
(`$raw_user_agent`, not in linked visits), and its time zone (`$timezone`). The game adds whether the app is `installed`, the language
of its menus (`language`), whether this visit is `linked` and, once you have a game, the game's language (`game_language`).

### Visits that are not linked

From the user agent, the time zone, the address and your IP address PostHog makes a code that changes every day, to count visitors.
It then drops the user agent and the IP address, and makes no profile (`$cookieless_mode`, `$process_person_profile`). So we can see
how many people did something on one day, and in what order, but not that someone who came back the next day is the same person.

Nothing is stored in your browser for any of this. opensinnoh.com always counts this way. With Do Not Track or
Global Privacy Control on, nothing at all is counted, linked or not.

### Linked visits

If you allow it, in the setup or with Options › Privacy › Link visits, the game makes a random number and keeps it in this browser's
storage (`lantern-nds:linked-visits`). It is made from nothing of yours: not from your save, your trainer ID, your ROM or your device.
From the next time the game's page opens (Start playing opens it again, too), every event in the table above goes to PostHog with this number in place of the daily code, so we
can see that the same browser came back days later, and what it did over time. The number is in no save, no exported file and no error
report. We do not know who you are, but the events of one number belong together, so they are less anonymous than the others.

Such an event also has a second random number for the visit, which is kept nowhere and is new each time you open the game or
after a break of half an hour (`$session_id`). It tells PostHog not to look up a place from your address (`$geoip_disable`), and names an
address that is nobody's where PostHog would otherwise keep yours (`$ip`). PostHog makes no profile of these visits either.

Turning Link visits off deletes the number from this browser at once, and your visits are counted as before. What was already sent stays
with PostHog under the old number, which nothing in your browser leads to any more. If you turn it on again, you get a new number that has
nothing to do with the old one. Clearing the browser's data for the game deletes the number too.

Players who allowed error reports before this was asked did not allow this: their visits are not linked unless they turn it on.
