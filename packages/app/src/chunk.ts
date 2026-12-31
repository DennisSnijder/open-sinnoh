/**
 * Lazy chunks (the game, the battle engine, photo mode, the cartridge save's reader, the mod sandbox). A failed chunk load is retried once: a dropped connection
 * recovers. That works in Chromium only, which fetches a failed module again; WebKit (every iPhone browser, Safari)
 * remembers the failure, of the chunk or of a file it imports, for as long as the page lives, and never asks again
 * (measured, Chromium 159 and macOS 27's WebKit). A tab left open across a deploy asks for files of the old build,
 * which are gone, so the retry fails in both. The error then goes on to the crash screen, which keeps the player's place
 * and offers a reload (OPEN-SINNOH-2). Once the service worker has the build (public/sw.js), its files come from there.
 */
export function isChunkError(e: unknown): boolean {
  return e instanceof StaleBuildError || (e instanceof Error && /dynamically imported module|Importing a module script failed|error loading dynamically imported/i.test(e.message));
}

/** A file of this build that the server no longer has (the demo's, pack-source.ts `staticSource`): a deploy replaced the build. The start restarts once into the latest (stale-build.ts). */
export class StaleBuildError extends Error {}

export function loadChunk<T>(load: () => Promise<T>): Promise<T> {
  return load().catch((e: unknown) => {
    if (!isChunkError(e)) throw e;
    console.warn('chunk load failed, retrying once:', (e as Error).message);
    return load();
  });
}
