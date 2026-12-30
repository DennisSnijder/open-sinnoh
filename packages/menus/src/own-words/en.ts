/** OpenSinnoh's own words in the menus where the game has none, in English. */
import type { MysteryGiftId } from '@opensinnoh/contracts';

export interface MenuWords {
  /** Mystery Gift's gift code prompt, over the naming keyboard (the ROM has no such prompt). */
  giftCode: string;
  /** The lines of the OpenSinnoh card after the credits. */
  creditsCard: readonly string[];
  /** The built-in Mystery Gifts' Wonder Cards: the title and the description (the card shows three lines of text). */
  wonderCards: Readonly<Record<MysteryGiftId, { title: string; description: string }>>;
}

export const EN: MenuWords = {
  giftCode: 'Gift code?',
  creditsCard: ['OpenSinnoh — an unofficial fan engine. Not affiliated with Nintendo, Game Freak or The Pokémon Company.', 'Made by the OpenSinnoh contributors.'],
  wonderCards: {
    darkrai: { title: 'Member Card', description: 'A Member Card for the Harbor Inn in Canalave City. Spend a night there, and you may dream of a faraway island.' },
    shaymin: { title: 'Oak’s Letter', description: 'A letter from Professor Oak. Bring it to Route 224 once the National Pokédex is yours.' },
    arceus: { title: 'Azure Flute', description: 'A flute with an otherworldly melody. Play it at Spear Pillar, atop Mt. Coronet, and see what answers.' },
    rotom: { title: 'Secret Key', description: 'The key to a hidden room in the Galactic Eterna Building, full of appliances a Pokémon may like.' },
    regigigas: { title: 'Regigigas', description: 'A Regigigas met in a fateful encounter. Take it to Sinnoh’s ancient ruins, and the titans may stir.' },
  },
};
