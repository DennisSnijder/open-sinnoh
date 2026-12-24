// The scripts the engine starts itself (newGame's labels, tile behaviours) and the trainer battles' flow: our own
// scripts on the decomp's trainer commands (as the fixture's).
import { eq, label, ne, test } from '@opensinnoh/script';
import { RESULT, say, t, v } from './lib/common.ts';

const TRAINER_0 = v('VAR_0x8004');
const COUNT = v('VAR_0x8004');
const SLOT = v('VAR_0x8005');
const PRE = v('VAR_MSG_PRE');
const POST = v('VAR_MSG_POST');
const FEW = v('VAR_MSG_FEW');
const WAIT_0 = label('demo:Battles_WaitApproach0');

const plain = (name: string, text: string) =>
  label(`demo:${name}`, (s) => {
    s.lockAll();
    say(s, t(text));
    s.releaseAll();
    s.end();
  });

export default [
  plain('Common_RepelWoreOff', 'Common_Text_SprayWoreOff'),
  label('demo:Common_HatchEgg', (s) => {
    s.lockAll();
    s.message(t('Common_Text_Oh'));
    s.waitAbPress();
    s.closeMessage();
    s.hatchEgg();
    s.releaseAll();
    s.end();
  }),
  // Every party member poison left with its last HP is cured, with one line for all.
  label('demo:Common_PoisonFainted', (s) => {
    s.lockAll();
    s.getPartyCount(COUNT);
    s.setVarFromValue(SLOT, 0);
    s.goTo(label('demo:Common_PoisonFaintedNext'));
  }),
  label('demo:Common_PoisonFaintedNext', (s) => {
    s.survivePoison(RESULT, SLOT);
    s.addVar(SLOT, 1);
    s.if(ne(SLOT, COUNT), (s) => s.goTo(label('demo:Common_PoisonFaintedNext')));
    say(s, t('Common_Text_PoisonSpent'));
    s.releaseAll();
    s.end();
  }),
  plain('Common_Bookshelf', 'Common_Text_Bookshelf'),
  label('demo:Common_PC', (s) => {
    s.lockAll();
    say(s, t('Common_Text_Pc'));
    s.openPokemonStorage(2);
    s.releaseAll();
    s.end();
  }),

  // Talking to a trainer: the battle, or their line once beaten.
  label('demo:Battles_Trainer', (s) => {
    s.lockAll();
    s.facePlayer();
    s.getTrainerId(TRAINER_0);
    s.if(test((s) => s.checkTrainerFlag(TRAINER_0), 'eq'), (s) => s.goTo(label('demo:Battles_PostBattle')));
    s.goTo(label('demo:Battles_Encounter'));
  }),
  label('demo:Battles_Encounter', (s) => {
    s.playTrainerEncounterBgm(TRAINER_0);
    s.openMessage();
    s.getTrainerMessageTypes(PRE, POST, FEW);
    s.printTrainerDialogue(TRAINER_0, PRE);
    s.closeMessage();
    s.setMoveCodeForFacingDirection();
    s.startTrainerBattle(TRAINER_0, 0);
    s.checkWonBattle(RESULT);
    s.if(eq(RESULT, 0), (s) => {
      s.blackOutFromBattle();
      s.releaseAll();
      s.end();
    });
    s.setTrainerFlag(TRAINER_0);
    s.releaseAll();
    s.end();
  }),
  label('demo:Battles_PostBattle', (s) => {
    s.openMessage();
    s.getTrainerMessageTypes(PRE, POST, FEW);
    s.printTrainerDialogue(TRAINER_0, POST);
    s.waitButton();
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),

  // A trainer saw the player (the world starts this after the sighting). The demo's trainers battle alone.
  label('demo:Battles_ApproachingTrainer', (s) => {
    s.lockAll();
    s.getApproachingTrainerId(0, TRAINER_0);
    s.playTrainerEncounterBgm(TRAINER_0);
    s.startApproachingTrainerTask(0);
    s.call(WAIT_0);
    s.openMessage();
    s.printTrainerDialogue(TRAINER_0, 0);
    s.closeMessage();
    s.startTrainerBattle(TRAINER_0, 0);
    s.checkWonBattle(RESULT);
    s.if(eq(RESULT, 0), (s) => {
      s.blackOutFromBattle();
      s.releaseAll();
      s.end();
    });
    s.setTrainerFlag(TRAINER_0);
    s.releaseAll();
    s.end();
  }),
  label(WAIT_0.id, (s) => {
    s.checkIsApproachingTrainerTaskDone(0, RESULT);
    s.if(eq(RESULT, 0), (s) => s.goTo(WAIT_0));
    s.return();
  }),
];
