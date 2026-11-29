// The Echo Hollow (one ROM chunk: a cave room in deep fog: an inner room in a ring of corridors whose outer doorways are long sealed): the three
// verses of the shrine stones, carved again here so the tale would never be lost. Each carving read is copied down
// (VERSE flags); the glade's stones read only with their verse. A researcher hints at the order, a Dragon Tamer
// spots the player and battles, a Dragon Fang hides in a corner. The inner room's door back to the Mistward Path; the
// north door into the Fogwood. The view keeps to the room (the zone's cameraBounds): no void beside its corridors.
import { item, label, not, type Flag, type Text } from '@opensinnoh/script';
import { clearOnceCalm, DIR, f, find, line, say, SE_SELECT, SE_SPARKLE, t, talk, trainerSpots, trainerTalk, VERSE, WOODS, zone } from './lib/common.ts';

/** A carving: its sun and verse; the first time, copied down. */
const carving = (name: string, verse: Text, copied: Flag) =>
  label(`fogbound-valley:EchoHollow_Carving${name}`, (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    line(s, t(`Text_Carving${name}`));
    line(s, verse);
    s.if(not(copied), (s) => {
      s.setFlag(copied);
      s.bufferPlayerName(0);
      s.playSe(SE_SPARKLE);
      line(s, t('Text_VerseNoted'));
    });
    s.closeMessage();
    s.releaseAll();
    s.end();
  });

export default [
  clearOnceCalm('fogbound-valley:EchoHollow_OnTransition'),

  carving('Dusk', t('Text_StoneDusk'), VERSE.DUSK),
  carving('Noon', t('Text_StoneNoon'), VERSE.NOON),
  carving('Dawn', t('Text_StoneDawn'), VERSE.DAWN),

  talk('fogbound-valley:EchoHollow_Researcher', t('Text_ResearcherHint')),
  // The Dragon Tamer looks north up the east corridor's inner lane; he spots the player within five tiles.
  ...trainerSpots('fogbound-valley:EchoHollow_TamerSpots', 'fogbound-valley:TRAINER_DRAGON_TAMER_ROURKE', f('FLAG_BEAT_TAMER'), t('Text_TamerIntro')),
  trainerTalk('fogbound-valley:EchoHollow_Tamer', 'fogbound-valley:TRAINER_DRAGON_TAMER_ROURKE', f('FLAG_BEAT_TAMER'), t('Text_TamerIntro'), t('Text_TamerAfter')),
  find('fogbound-valley:EchoHollow_DragonFang', item('platinum:ITEM_DRAGON_FANG'), 1, f('FLAG_ITEM_DRAGON_FANG')),

  label('fogbound-valley:EchoHollow_Sealed', (s) => {
    s.lockAll();
    say(s, t('Text_HollowNoWay'));
    s.releaseAll();
    s.end();
  }),

  // Out by the inner room's door, beside the cave mouth on the Mistward Path (its outer south door is sealed).
  label('fogbound-valley:EchoHollow_ExitSouth', (s) => {
    s.lockAll();
    s.warp(zone('MISTWARD_PATH'), 0, 36, 47, DIR.RIGHT);
    s.releaseAll();
    s.end();
  }),

  // North into the Fogwood, at the start of its paths (the woods' turns start again from there).
  label('fogbound-valley:EchoHollow_ExitNorth', (s) => {
    s.lockAll();
    s.setVarFromValue(WOODS, 0);
    s.warp(zone('FOGWOOD'), 0, 33, 54, DIR.RIGHT);
    s.releaseAll();
    s.end();
  }),
];
