/**
 * Linked visits (docs/decisions.md): a player who allows it is counted under one random number over time (analytics.ts), so the
 * counts can say how many come back. The number is made for this alone when they say yes, from nothing of theirs, and is kept in this
 * browser only: in no save, no exported file, no error report and no crash text. Turning it off deletes it; a later yes makes
 * a new one. None stored is a no, which every player has who was never asked for this (those who answered the setup before it was).
 */
import { forget, readStored, store } from '../device-store.ts';

/** A new key with the stored names' pre-rename prefix. */
export const LINK_KEY = 'lantern-nds:linked-visits';
const UUID = /^[\da-f]{8}-[\da-f]{4}-[47][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

/** A UUIDv4, or with a time (ms) a UUIDv7, which starts with it. (`crypto.randomUUID` is missing on a page opened over plain http.) */
export function uuid(time?: number): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  if (time !== undefined) for (let i = 0; i < 6; i++) b[i] = Math.floor(time / 2 ** (8 * (5 - i)));
  b[6] = (b[6]! & 0x0f) | (time === undefined ? 0x40 : 0x70);
  b[8] = (b[8]! & 0x3f) | 0x80;
  return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
}

/** The number, or null: visits are not linked (anything unreadable is a no). */
export function linkId(): string | null {
  const stored = readStored(LINK_KEY);
  return stored !== null && UUID.test(stored) ? stored : null;
}

/** The player's word; the error message when storage refuses (they stay unlinked). */
export function setLinked(on: boolean): string | null {
  if (!on) return forget(LINK_KEY), null;
  return linkId() === null ? store(LINK_KEY, uuid()) : null;
}

/** PostHog's own rule for a visit: over after half an hour without an event, and after a day at most. */
const IDLE_MS = 30 * 60_000;
const LONGEST_MS = 23 * 3_600_000;
/** The visit's number, in memory only: each page load is a visit of its own. */
export function newSession(): (now: number) => string {
  let id = '';
  let started = -Infinity;
  let last = -Infinity;
  return (now) => {
    if (now - last > IDLE_MS || now - started > LONGEST_MS) id = uuid((started = now));
    last = now;
    return id;
  };
}
