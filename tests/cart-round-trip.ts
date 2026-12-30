/**
 * A state of ours written as a Platinum cartridge file and read back (packages/cart-save), for the tests that do it on many
 * states: what must come back, which is all but what docs/research/cartridge-save.md lists as left out.
 */
import type { GameState, Registries } from '@opensinnoh/contracts';
import { nsOf, type Id, type Pokemon } from '@opensinnoh/core';
import { exportCartSave, importCartSave, updateFromCart, type CartExport } from '@opensinnoh/cart-save';
import { labelZones, SEEN_FORMS } from '../packages/cart-save/src/layout.ts';

const own = (id: Id): boolean => nsOf(id) === 'platinum';
const ownKeys = <T>(of: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(of).filter(([id, v]) => own(id as Id) && v));

/** Every value of `was` that `now` has differently or not at all, by path. */
export function lost(was: unknown, now: unknown, at = ''): string[] {
  if (was === undefined) return [];
  if (was === null || typeof was !== 'object') return Object.is(was, now) ? [] : [`${at}: ${JSON.stringify(was)} → ${JSON.stringify(now)}`];
  if (now === null || typeof now !== 'object') return [`${at}: gone`];
  if (Array.isArray(was) && was.length !== (now as unknown[]).length) return [`${at}: ${was.length} → ${(now as unknown[]).length}`];
  return Object.entries(was).flatMap(([k, v]) => lost(v, (now as Record<string, unknown>)[k], at ? `${at}.${k}` : k));
}

/** What of `state` a file keeps, in a form in which it can be compared with what comes back. */
function kept(state: GameState, center: boolean, registries: Registries): object {
  const zones = labelZones(registries);
  /** A place a Pokémon was met: the map with its label, its houses' too. */
  const place = (zone: Id | null) => (zone && zones.get(registries.zones.get(zone)?.mapPopup?.label ?? -1)) ?? null;
  const mon = (m: Pokemon): object => ({
    ...m,
    // Worked out again for a Pokémon that lies in the PC or the Day Care.
    ...(state.party.includes(m) ? {} : { stats: undefined, hp: undefined }),
    heldItem: m.heldItem && own(m.heldItem) ? m.heldItem : null,
    // A setup's Pokémon may have these where the game's own have not.
    language: undefined, capsule: m.capsule && state.party.includes(m) ? m.capsule : undefined,
    met: { ...m.met, level: m.isEgg ? 0 : m.met.level, zone: place(m.met.zone), ...(m.met.egg ? { egg: { ...m.met.egg, zone: place(m.met.egg.zone) } } : {}) },
  });
  const { frontier: f, pokedex: dex, poketch, roamers, gameTime, records, playTime } = state;
  const facility = (x: object | undefined) => x && { ...x, save: undefined };
  /** The maps last walked, which the roaming Pokémon go by. */
  const map = (zone: Id | null | undefined) => (zone && own(zone) ? zone : null);
  const partner = center && state.hasPartner;
  return {
    names: { player: state.names.player, rival: state.names.rival },
    // The floor's height is the map's: it is worked out on arrival.
    ...(center ? {} : { player: { ...state.player, y: undefined } }),
    flags: Object.keys(ownKeys(state.flags)).filter((id) => !/FLAG_(COMMUNICATION_CLUB_ACCESSIBLE|HAS_PARTNER)$/.test(id) && registries.flags.get(id as Id)!.sourceIndex! < 2912).sort(),
    vars: Object.fromEntries(Object.entries(ownKeys(state.vars)).filter(([id]) => registries.vars.get(id as Id)!.sourceIndex! < 0x4120 && !(partner && id.endsWith(':VAR_PARTNER_TRAINER_ID')))),
    badges: state.badges.filter(own).sort(),
    party: state.party.map(mon),
    boxes: state.boxes.map((b) => ({ ...b, slots: b.slots.map((m) => m && mon(m)) })),
    daycare: { ...state.daycare, mons: state.daycare.mons.map((d) => d && { ...d, mon: mon(d.mon) }) },
    bag: Object.fromEntries(Object.entries(state.bag).map(([pocket, slots]) => [pocket, slots.filter((s) => own(s.item))])),
    pokedex: {
      ...dex, seen: dex.seen.filter(own).sort(), caught: dex.caught.filter(own).sort(),
      // Both genders of each form are not kept, only of the species; the forms are, where Platinum counts them (Cherrim's it does not).
      forms: Object.fromEntries(Object.entries(dex.forms).filter(([id]) => own(id as Id) && SEEN_FORMS[registries.species.get(id as Id)!.sourceIndex!]).map(([id, looks]) => [id, [...new Set(looks.map((l) => l.form))].sort((a, b) => a - b)])),
    },
    poketch: { ...poketch, apps: poketch.apps.length ? [...poketch.apps].filter(own).sort() : undefined, current: poketch.current && own(poketch.current) ? poketch.current : undefined, appState: undefined, appsOff: undefined },
    gameTime: { ...gameTime, now: { ...gameTime.now, utc: undefined } },
    records: { ...records, hallOfFame: records.hallOfFame ?? undefined, counts: Object.fromEntries(Object.entries(records.counts).filter(([, n]) => n)) },
    frontier: f && { ...f, save: undefined, factory: facility(f.factory), hall: f.hall && { ...facility(f.hall), records: f.hall.records.map(ownKeys) }, castle: facility(f.castle), arcade: facility(f.arcade) },
    roamers: { ...roamers, johto: undefined, current: map(roamers.current), previous: map(roamers.previous) },
    journal: state.journal.filter((p) => own(p.zone)),
    safari: state.safari && (state.safari.balls || state.safari.steps || state.safari.caught) ? state.safari : undefined,
    badgePolish: state.badgePolish && ownKeys(state.badgePolish), blackOut: state.blackOut && own(state.blackOut) ? state.blackOut : undefined, previousZone: state.previousZone && own(state.previousZone) ? state.previousZone : undefined,
    playTime,
    ...Object.fromEntries((['gender', 'trainerId', 'appearance', 'currentBox', 'money', 'runningShoes', 'cyclingGear', 'startDate', 'coins', 'registeredItem', 'wallpapersUnlocked', 'repel', 'poisonSteps', 'mapHistory', 'flute', 'signature', 'options', 'hallOfFame', 'tabletName', 'berryPatches', 'poffins', 'fashionCase', 'encounters', 'underground', 'sealCase', 'unlockedToughWords', 'mailbox'] as const).map((k) => [k, k === 'registeredItem' && state[k] && !own(state[k]) ? null : state[k]])),
  };
}

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Writes `state`, reads it, writes that and reads it again. `lost`: what did not come back and should have; `drift`: what
 * the second time changed; `update`: what the save itself would lose by taking its own file in. All must be empty.
 */
export function cartRoundTrip(state: GameState, registries: Registries, base: GameState): { out: CartExport; back: GameState; lost: string[]; drift: string[]; update: string[] } {
  const out = exportCartSave(state, registries);
  const center = out.left.some((l) => l.code === 'center');
  const back = importCartSave(out.file, registries, base).state;
  const second = importCartSave(exportCartSave(back, registries).file, registries, base).state;
  const updated = updateFromCart(state, back, registries, base);
  return {
    out, back,
    lost: lost(plain(kept(state, center, registries)), plain(kept(back, center, registries))),
    drift: lost(plain(back), plain(second)),
    update: typeof updated === 'string' ? [updated] : [...lost(plain(state), plain(updated.state)), ...lost(plain(updated.state), plain(state))],
  };
}
