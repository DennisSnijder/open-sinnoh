/** What a stored import is, and whether this version of the app can play it (main.ts, update-roms.ts). */
import type { ImportedGame } from './game-scope.ts';
import { ADDON_VERSION, HEARTGOLD_VERSION, IMPORTER_VERSION } from './importer.ts';
import type { ImportMeta } from './store.ts';

/** The add-on (Johto's HeartGold ROM), or a base game's (Platinum's metas carry no `base`). */
export type ImportKind = 'addon' | ImportedGame;
export const kindOf = (m: ImportMeta): ImportKind => (m.addon ? 'addon' : (m.base ?? 'platinum'));

/** The importer version an import of each kind must have. The build's service worker tells the versions before it (vite.config.ts, `announce`). */
export type ImporterVersions = Record<ImportKind, string>;
export const VERSIONS: ImporterVersions = { addon: ADDON_VERSION, platinum: IMPORTER_VERSION, heartgold: HEARTGOLD_VERSION };

/** An import from an older importer (or add-on version): never played again, only removed. */
export const outdated = (m: ImportMeta): boolean => m.importerVersion !== VERSIONS[kindOf(m)];
