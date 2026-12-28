// Goldenrod and its roads (docs/research/johto-expansion.md, J5): the Gym, the Department Store, the houses and the
// trainers run as HeartGold has them. These replace what needs a Pokégear, a photo album or a shop we leave out.
import { eq, item, label, text, type Text } from '@opensinnoh/script';
import { greet, hf, hv, line, RESULT, SE_SELECT, say, t } from './lib/common.ts';

const BICYCLE = item('platinum:ITEM_BICYCLE');
/** HeartGold's SEQ_SE_DP_KAIDAN2 (someone leaving). */
const SE_LEAVE = 1538;
/** The friend and the Marill in the Day Care. */
const FRIEND = 1;
const MARILL = 2;
/** VAR_UNK_408E, the Day Care's story, past its last scene: 2 to 4 are the friend's number and the calls about Eggs. */
const DAY_CARE_MET = 5;

/** Someone with one thing to say. */
const speaks = (name: string, what: string) =>
  label(`johto:${name}`, (s) => {
    greet(s);
    say(s, t(what));
    s.releaseAll();
    s.end();
  });

export default [
  // Cameron the photographer, about on some days: he has no film, so there are no photos.
  speaks('Cameron', 'Text_Cameron'),
  // Buena has HeartGold's own line while Team Rocket holds the tower.
  label('johto:RadioTower_Buena', (s) => {
    greet(s);
    s.if(
      hf('FLAG_ROCKET_TAKEOVER_ACTIVE'),
      (s) => say(s, text('hgss:msg_0066_D23R0102_00009')),
      (s) => say(s, t('Text_Buena')),
    );
    s.releaseAll();
    s.end();
  }),
  speaks('Tunnel_DressUp', 'Text_DressUpClosed'),
  speaks('Tunnel_PhotoStudio', 'Text_PhotoStudioClosed'),
  speaks('Tunnel_Drawing', 'Text_DrawingClosed'),
  label('johto:GameCorner_Door', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    say(s, t('Text_GameCornerClosed'));
    s.releaseAll();
    s.end();
  }),
  // The friend introduces the player to the couple: HeartGold's scene without the phone number at its end.
  label('johto:DayCare_Friend', (s) => {
    const says = (last: boolean, male: Text, female: Text) => {
      s.getPlayerGender(RESULT);
      const show = last ? say : line;
      s.if(
        eq(RESULT, 0),
        (s) => show(s, male),
        (s) => show(s, female),
      );
    };
    s.lockAll();
    s.bufferPlayerName(0);
    for (let i = 0; i < 5; i++) says(i === 4, text(`hgss:msg_0385_R34R0101_0000${i}`), text(`hgss:msg_0385_R34R0101_000${i + 10}`));
    s.playSe(SE_LEAVE);
    s.removeObject(FRIEND);
    s.removeObject(MARILL);
    s.waitSe(SE_LEAVE);
    s.setVarFromValue(hv('VAR_UNK_408E'), DAY_CARE_MET);
    s.setFlag(hf('FLAG_UNK_22D'));
    s.releaseAll();
    s.end();
  }),
  // The Bike Shop's owner lends a Bicycle in return for riding it about; a trainer who has one need only ride it.
  label('johto:BikeShop_Owner', (s) => {
    s.if(hf('FLAG_UNK_089'), (s) => s.goTo(label('hgss:scr_seq_T25R0201_000')));
    s.checkItem(BICYCLE, 1, RESULT);
    s.if(eq(RESULT, 0), (s) => s.goTo(label('hgss:scr_seq_T25R0201_000')));
    greet(s);
    say(s, t('Text_BikeShopOwner'));
    s.setFlag(hf('FLAG_UNK_089'));
    s.releaseAll();
    s.end();
  }),
];
