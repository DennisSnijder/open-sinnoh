/** What the player reads about two mods at once: why they do not load together, and what both change. */
import { bothChange, type PackData, type PackError } from '@opensinnoh/core';
import { ModClashError } from '@opensinnoh/game';
import { S } from './strings/index.ts';

type Kind = keyof typeof S.mods.kinds;
/** The registries a player has a word for (`scripts`: labels); the others are "other things". */
const KIND: Record<string, Kind> = {
  zones: 'maps', encounters: 'maps', distortionRooms: 'maps', chunks: 'maps', matrices: 'maps', areas: 'maps',
  texts: 'texts', scripts: 'events', species: 'pokemon', trainers: 'trainers', moves: 'moves', items: 'items', marts: 'shops',
  sprites: 'pictures', models: 'pictures', props: 'pictures', ui2d: 'pictures', pokemonSprites: 'pictures', trainerSprites: 'pictures', battleBackgrounds: 'pictures', battleTerrains: 'pictures', titleScreens: 'pictures', textureAnimations: 'pictures',
  sequences: 'sounds', soundBanks: 'sounds', waveArchives: 'sounds', cries: 'sounds',
};

/** Why the packs do not load: two mods that clash by their names, anything else in the loader's words. */
export function packProblem(e: PackError, names: ReadonlyMap<string, string>): string {
  return e instanceof ModClashError ? S.mods.clash(S.mods.list(e.mods.map((id) => names.get(id) ?? id))) : e.message;
}

/** What `mod` changes that the other mods that are on change too, one sentence for each of them; `on` is in load order. */
export function alsoChanged(mod: PackData, on: readonly PackData[]): string[] {
  return on.flatMap((other) => {
    if (other === mod) return [];
    const counts = new Map<Kind, number>();
    for (const [registry, n] of Object.entries(bothChange(mod, other))) counts.set(KIND[registry] ?? 'other', (counts.get(KIND[registry] ?? 'other') ?? 0) + n);
    if (!counts.size) return [];
    const things = (Object.keys(S.mods.kinds) as Kind[]).flatMap((k) => (counts.has(k) ? [S.mods.kinds[k](counts.get(k)!)] : []));
    const wins = on.indexOf(mod) > on.indexOf(other) ? mod : other;
    return [S.mods.alsoChanged(other.manifest.name, things.join(', '), wins.manifest.name)];
  });
}
