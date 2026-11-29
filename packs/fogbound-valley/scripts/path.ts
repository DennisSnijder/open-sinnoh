// The Mistward Path (one ROM chunk of the mountain paths east of Celestic, in thick fog): the way in from Route 210.
// Corwin's dropped notebook in the grass (the Compass's first find), a Celestic villager who remembers the lake, an
// Ace Trainer who spots the player, a Dusk Ball and a hidden Moon Stone; the hiker lost in the Fogwood waits here once he is out. The cave
// mouth in the west cliff leads into the Echo Hollow; the east end back to the elder.
import { ge, item, label, variable } from '@opensinnoh/script';
import { clearOnceCalm, DIR, f, find, line, NIGHT, ROUTE_210, RESULT, say, SE_SELECT, t, talk, trainerSpots, trainerTalk, zone } from './lib/common.ts';

const NOTES = 1;
/** 0 until the first arrival's lines have shown. */
const ARRIVED = variable('fogbound-valley:VAR_FOGBOUND_ARRIVED');

export default [
  clearOnceCalm('fogbound-valley:MistwardPath_OnTransition'),

  // The first steps into the mist (onFrame while VAR_FOGBOUND_ARRIVED is 0).
  label('fogbound-valley:MistwardPath_Arrival', (s) => {
    s.lockAll();
    s.getTimeOfDay(RESULT);
    s.if(ge(RESULT, NIGHT), (s) => say(s, t('Text_ArriveNight')), (s) => say(s, t('Text_ArriveDay')));
    s.setVarFromValue(ARRIVED, 1);
    s.releaseAll();
    s.end();
  }),

  // Corwin's notebook: where the verses are, and what the Fogwood does.
  label('fogbound-valley:MistwardPath_Notes', (s) => {
    s.playSe(SE_SELECT);
    s.lockAll();
    line(s, t('Text_NotesFound'));
    s.closeMessage();
    s.setFlag(f('FLAG_FOUND_NOTES'));
    s.setFlag(f('FLAG_ITEM_NOTES'));
    s.removeObject(NOTES);
    s.releaseAll();
    s.end();
  }),

  talk('fogbound-valley:MistwardPath_Villager', t('Text_VillagerTale'), t('Text_VillagerAfter')),
  talk('fogbound-valley:MistwardPath_Hiker', t('Text_HikerOut')),
  // The Ace Trainer looks west across the grass; she spots the player within five tiles.
  ...trainerSpots('fogbound-valley:MistwardPath_AceSpots', 'fogbound-valley:TRAINER_ACE_TRAINER_MAEVE', f('FLAG_BEAT_ACE'), t('Text_AceIntro')),
  trainerTalk('fogbound-valley:MistwardPath_Ace', 'fogbound-valley:TRAINER_ACE_TRAINER_MAEVE', f('FLAG_BEAT_ACE'), t('Text_AceIntro'), t('Text_AceAfter')),
  find('fogbound-valley:MistwardPath_DuskBalls', item('platinum:ITEM_DUSK_BALL'), 3, f('FLAG_ITEM_DUSK_BALLS'), 5),
  find('fogbound-valley:MistwardPath_MoonStone', item('platinum:ITEM_MOON_STONE'), 1, f('FLAG_ITEM_MOON_STONE')),

  // Back to Route 210, beside the elder, facing east.
  label('fogbound-valley:MistwardPath_ExitEast', (s) => {
    s.lockAll();
    s.warp(ROUTE_210, 0, 548, 525, DIR.RIGHT);
    s.releaseAll();
    s.end();
  }),

  // Into the Echo Hollow, by the door into its inner room.
  label('fogbound-valley:MistwardPath_ToHollow', (s) => {
    s.lockAll();
    s.warp(zone('ECHO_HOLLOW'), 0, 11, 15, DIR.UP);
    s.releaseAll();
    s.end();
  }),
];
