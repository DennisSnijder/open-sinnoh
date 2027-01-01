# Deploying

The production build is a static site: `pnpm build` writes `dist/`, and `pnpm preview` serves
it locally. It contains no ROM content; players import their own ROM in the browser. What it ships:

- the app (`index.html`, `assets/` with content-hashed names, cached for a year) and `sw.js`, the service
  worker, which caches the app at install;

The original no-ROM demo (`packs/demo`) is for development and tests and is not in the production build; `pnpm perf
--bundle` refuses a build that has it. The landing page builds separately with `pnpm site:build` (`site/dist`, see
`site/README.md`).

**Vercel:** import the repository; `vercel.json` sets the pnpm install, the build, the `dist` output and cache
headers, and `package.json` pins Node 24. `.vercelignore` keeps ROMs and anything derived from them out of
CLI uploads (`vercel deploy` from a local folder).

**Cross-origin isolation.** The app is served with `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` (vercel.json; `vite.config.ts` for the dev and preview servers): the mod
sandbox's Worker answers the page through a SharedArrayBuffer, which only an isolated page has. Any other host needs
the same two headers on every file. Everything the app loads is its own; error reports are sent by
fetch, which isolation allows, and the counts to the app's own address. Without the headers (or over plain http other than localhost) the game runs, but mod
Pokétch apps are off, with a notice; the same in a frame of another site's page, which is never isolated.

**Counts.** `vercel.json` (and `site/vercel.json`) rewrites `/counts` to PostHog's capture endpoint
([privacy](privacy.md)). Only a production deployment on Vercel sends any; PostHog's project needs cookieless tracking on and client IP addresses discarded; the key is in `packages/ui/src/counts.ts`. After
going live, `pnpm tsx tools/check-counts.ts https://play.opensinnoh.com https://opensinnoh.com` checks that the address answers
and sends two events to compare in PostHog: they have one distinct id when the visitor's address gets
through. Another host needs a rewrite of its own, or its counts go nowhere.

**Error reports (optional).** Set these environment variables; without them the build sends nothing and makes
no source maps:

- `VITE_SENTRY_DSN`: the Sentry project's DSN (build time, ends up in the client bundle; a DSN is public).
- `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`: for source-map upload. Read at build time only, never
  shipped. With all three, the build makes hidden source maps, uploads them for the release and deletes them
  from `dist/`; with any missing, there are no maps and no upload.

The release is the commit (`VERCEL_GIT_COMMIT_SHA`), the environment Vercel's (`production`, `preview`).
Never commit any of these values.

Both builds ship `third-party-notices.txt`, a copy of [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
