/**
 * What a cartridge's save says that our state has no place for: a foreign species name behind a Pokémon nobody named, the
 * game it comes from, a Wonder Card's text, a friend's records. It stays with the thing it is about as a list of threes: where,
 * what this writer puts there, and what the file has. A later export puts the file's value back where the writer still says
 * the same, so a Pokémon nobody touched goes out with the bytes it came in with.
 */
import type { Bytes, Writer } from './file.ts';
import { CLIPS, MISC, MIXED_RNG, PART, PLAYER, POKEDEX, UNDERGROUND } from './layout.ts';

/** Bytes from `at` on, taken `unit` at a time: as large as the numbers there, so that none is put together from two. */
interface Span {
  at: number;
  size: number;
  unit: 1 | 2 | 4;
  /** A name: letters up to 0xffff, put back as a whole or not at all, so that two names are never mixed (Kabuto in another language becomes Kabutops). */
  name?: true;
}
const span = (at: number, size: number, unit: Span['unit']): Span => ({ at, size, unit });
const name = (at: number, letters: number): Span => ({ ...span(at, letters * 2, 2), name: true });
const part = (from: keyof typeof PART, to: keyof typeof PART, unit: Span['unit'] = 4): Span => span(PART[from], PART[to] - PART[from], unit);
/** A part that ends in its own checksum. */
const checked = (from: keyof typeof PART, to: keyof typeof PART): Span => span(PART[from], PART[to] - PART[from] - 4, 4);

/** Of a Pokémon as `openMon` gives it: all after its personality and checksum. Its form and gender share a pair with HeartGold's shiny leaves. */
export const MON_REST: readonly Span[] = [span(8, 56, 2), span(64, 2, 1), span(66, 6, 2), name(72, 11), span(94, 10, 2), name(104, 8), span(120, 116, 2)];
export const MAIL_REST: readonly Span[] = [span(0, 56, 2)];
/**
 * Of the general block: places that stay where they are. Not here: lists our state closes up (Bag, Mail, Poffins, journal), the
 * map and its people, and who the DS and its owner are (its address, birthday, network and e-mail account), which a save file of
 * ours should not carry about.
 */
export const GENERAL_REST: readonly Span[] = [
  span(PART.player + PLAYER.options, 2, 2),
  span(PART.player + PLAYER.name, 16, 2),
  span(PART.player + PLAYER.language, 1, 1),
  span(PART.pokedex + POKEDEX.spinda, 4, 4),
  span(PART.pokedex + POKEDEX.languages, POKEDEX.obtained - POKEDEX.languages, 1),
  part('palPad', 'misc'),
  span(PART.misc + MISC.berryPatches, MISC.mapFeatures, 1),
  span(PART.misc + MISC.rival, 38, 2),
  span(PART.misc + MISC.favorite + 2, 1, 1),
  span(PART.misc + MISC.greeting, MISC.extraKeys - MISC.greeting, 2),
  span(PART.underground + UNDERGROUND.records, UNDERGROUND.entranceX - UNDERGROUND.records, 4),
  span(PART.underground + UNDERGROUND.penalty, UNDERGROUND.spawnedTraps - UNDERGROUND.penalty, 1),
  span(PART.imageClips, CLIPS.accessories, 4),
  span(PART.mixedRng, MIXED_RNG.size * MIXED_RNG.players, 4),
  part('chatot', 'frontier'),
  part('frontier', 'encounters', 2),
  part('globalTrade', 'tv'),
  // Between the two stands how many the Safari Game caught, which our state has.
  span(PART.tv, 2948, 4),
  span(PART.tv + 2948, 3, 1),
  span(PART.tv + 2952, PART.rankings - PART.tv - 2956, 4),
  checked('rankings', 'wifiList'),
  checked('wifiHistory', 'mysteryGift'),
  checked('mysteryGift', 'palPark'),
  part('palPark', 'linkContest'),
  checked('linkContest', 'words'),
  checked('words', 'email'),
];

const READ = { 1: 'u8', 2: 'u16', 4: 'u32' } as const;
const WRITE = { 1: 'w8', 2: 'w16', 4: 'w32' } as const;
/** Where the numbers of a span lie, as far as the bytes go. */
const cells = ({ at, size, unit }: Span, length: number): number[] => Array.from({ length: Math.max(0, Math.min(size, length - at) / unit) }, (_, i) => at + i * unit);

/** The threes: where `file` differs from what we write. Of a name that is another, each letter of ours too. */
export function restOf(ours: Bytes, file: Bytes, spans: readonly Span[]): number[] {
  return spans.flatMap((span) => {
    const all = cells(span, file.data.length).map((at) => [at, ours[READ[span.unit]](at), file[READ[span.unit]](at)] as const);
    const end = span.name ? all.findIndex(([, was]) => was === 0xffff) : -1;
    const other = all.slice(0, end + 1).some(([, was, is]) => was !== is);
    return all.filter(([, was, is], i) => was !== is || (other && i <= end)).flat();
  });
}

/** Puts them back into what we write now. */
export function putBack(w: Writer, rest: readonly number[] | undefined, spans: readonly Span[]): void {
  if (!rest) return;
  const held = new Map(Array.from({ length: Math.floor(rest.length / 3) }, (_, i) => [rest[i * 3]!, [rest[i * 3 + 1]!, rest[i * 3 + 2]!]] as const));
  for (const span of spans) {
    const mine = cells(span, w.data.length).filter((at) => held.has(at));
    const same = mine.filter((at) => w[READ[span.unit]](at) === held.get(at)![0]);
    if (!span.name || same.length === mine.length) for (const at of same) w[WRITE[span.unit]](at, held.get(at)![1]!);
  }
}
