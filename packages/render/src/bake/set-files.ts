import type { AssetRef } from '@opensinnoh/contracts';

/** The file in which a texture set lists its textures, `<texture>__<palette>`. */
export const setList = (set: AssetRef): AssetRef => `${set}/index.json`;
export const setTexture = (set: AssetRef, name: string): AssetRef => `${set}/${name}.png`;
