/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The error report endpoint (Vercel env var); unset in dev, tests and forks: nothing is sent. */
  readonly VITE_SENTRY_DSN?: string;
  /** The build's commit (VERCEL_GIT_COMMIT_SHA, or `dev`), set by vite.config.ts. */
  readonly VITE_OPENSINNOH_RELEASE: string;
  /** The version of OpenSinnoh (package.json's), set by vite.config.ts. */
  readonly VITE_OPENSINNOH_VERSION: string;
  /** production, preview or development (VERCEL_ENV), set by vite.config.ts. */
  readonly VITE_OPENSINNOH_ENV: string;
  /** The demo's folder (`/demo/<hash>/`), set by tools/demo-pack.ts; null in the production build, which has no demo. */
  readonly OPENSINNOH_DEMO: string | null;
  /** The browser-test build only: the service worker registers when the URL has `?sw` (vite.browser.config.ts). */
  readonly OPENSINNOH_SW?: boolean;
}
