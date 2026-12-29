// The Colosseum's desk in Johto's Pokémon Centers and the League's entrance, without wireless: it sees the player off where it
// would ask for a set of rules, as Sinnoh's desk does. (The battle modes without rules end at the group's menu there too.)
import { label } from '@opensinnoh/script';

const COME_AGAIN = label('hgss:scr_seq_0004/off_34c');

export default [
  label('hgss:scr_seq_0004/off_4af', (s) => s.goTo(COME_AGAIN)),
  label('hgss:scr_seq_0004/off_59a', (s) => s.goTo(COME_AGAIN)),
];
