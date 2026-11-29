// Talking to a trainer, and a trainer who spotted the player (the world starts Battles_ApproachingTrainer).
import { label, type Script } from '@opensinnoh/script';
import { RESULT, v } from './lib/common.ts';

const TRAINER_0 = v('VAR_TRAINER_0');
const TRAINER_1 = v('VAR_TRAINER_1');
const PRE = v('VAR_MSG_PRE');
const POST = v('VAR_MSG_POST');
const FEW = v('VAR_MSG_FEW');

const battles = (name: string) => label(`fixture:Battles_${name}`);

/** Opens the box and prints the trainer's line of that message type. */
function dialogue(s: Script, msgType: typeof PRE): void {
  s.openMessage();
  s.getTrainerMessageTypes(PRE, POST, FEW);
  s.printTrainerDialogue(TRAINER_0, msgType);
}

/** The battle against the trainer(s) in the vars, then the flags that they were beaten. */
function battle(s: Script, second: 0 | typeof TRAINER_1 = 0): void {
  s.startTrainerBattle(TRAINER_0, second);
  s.checkWonBattle(RESULT);
  s.setTrainerFlag(TRAINER_0);
  if (second) s.setTrainerFlag(second);
  s.releaseAll();
  s.end();
}

/** Waits until approaching trainer `n` stands before the player. */
const waitApproach = (n: number) =>
  label(`fixture:Battles_WaitApproach${n}`, (s) => {
    s.checkIsApproachingTrainerTaskDone(n, RESULT);
    s.compareVarToValue(RESULT, 0);
    s.goToIf('eq', battles(`WaitApproach${n}`));
    s.return();
  });

export default [
  ...['Hiker', 'Twins', 'Camper', 'Picnicker'].map((name) => label(`fixture:Trainer_${name}`, (s) => s.goTo(battles('Trainer')))),
  label('fixture:Battles_Trainer', (s) => {
    s.lockAll();
    s.facePlayer();
    s.getTrainerId(TRAINER_0);
    s.checkTrainerFlag(TRAINER_0);
    s.goToIf('eq', battles('PostBattle'));
    s.checkIsTrainerDoubleBattle(RESULT);
    s.compareVarToValue(RESULT, 1);
    s.goToIf('ne', battles('Encounter'));
    s.checkHasTwoAliveMons(RESULT);
    s.compareVarToValue(RESULT, 0);
    s.goToIf('eq', battles('NotEnough'));
    s.goTo(battles('Encounter'));
  }),
  label('fixture:Battles_Encounter', (s) => {
    s.playTrainerEncounterBgm(TRAINER_0);
    dialogue(s, PRE);
    s.closeMessage();
    s.setMoveCodeForFacingDirection();
    battle(s);
  }),
  label('fixture:Battles_PostBattle', (s) => {
    dialogue(s, POST);
    s.waitButton();
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),
  label('fixture:Battles_NotEnough', (s) => {
    dialogue(s, FEW);
    s.waitAbPress();
    s.closeMessage();
    s.releaseAll();
    s.end();
  }),
  label('fixture:Battles_ApproachingTrainer', (s) => {
    s.lockAll();
    s.getApproachingTrainerType(RESULT);
    s.compareVarToValue(RESULT, 1);
    s.goToIf('eq', battles('ApproachDouble'));
    s.compareVarToValue(RESULT, 2);
    s.goToIf('eq', battles('ApproachTwo'));
    s.getApproachingTrainerId(0, TRAINER_0);
    s.playTrainerEncounterBgm(TRAINER_0);
    s.startApproachingTrainerTask(0);
    s.call(battles('WaitApproach0'));
    s.openMessage();
    s.printTrainerDialogue(TRAINER_0, 0);
    s.closeMessage();
    battle(s);
  }),
  label('fixture:Battles_ApproachDouble', (s) => {
    s.getApproachingTrainerId(0, TRAINER_0);
    s.playTrainerEncounterBgm(TRAINER_0);
    s.startApproachingTrainerTask(0);
    s.startApproachingTrainerTask(1);
    s.call(battles('WaitApproach0'));
    s.call(battles('WaitApproach1'));
    s.openMessage();
    s.printTrainerDialogue(TRAINER_0, 3);
    s.closeMessage();
    battle(s);
  }),
  label('fixture:Battles_ApproachTwo', (s) => {
    s.getApproachingTrainerId(0, TRAINER_0);
    s.playTrainerEncounterBgm(TRAINER_0);
    s.startApproachingTrainerTask(0);
    s.call(battles('WaitApproach0'));
    s.openMessage();
    s.printTrainerDialogue(TRAINER_0, 0);
    s.closeMessage();
    s.startApproachingTrainerTask(1);
    s.call(battles('WaitApproach1'));
    s.getApproachingTrainerId(1, TRAINER_1);
    s.openMessage();
    s.printTrainerDialogue(TRAINER_1, 0);
    s.closeMessage();
    battle(s, TRAINER_1);
  }),
  waitApproach(0),
  waitApproach(1),
];
