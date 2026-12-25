// Every line of Aurora Isle. A box holds two lines (`\n` between them) of about 36 letters; `{clear}` starts the next
// box; `{var 0}` is the player's name.
export const TEXTS: Record<string, string> = {
  // Halvard, the boatman, in Canalave City and at the island's jetty.
  HalvardFirst: 'I sail north from here, to an isle\nwith a lamp on top of it.{clear}The sea there used to light up green\nat night. Not for years now.',
  HalvardAsk: 'Will you come across to the\nAurora Isle?',
  HalvardLater: 'No hurry. She floats either way.',
  HalvardAboard: 'Mind the step.',
  HalvardLit: 'I can see the lamp from the bar\nthese days.{clear}First time in my life I have not\nhad to guess.',
  HalvardHome: 'Shall I take you back to\nCanalave City?',
  HalvardStay: 'I am here when you want me.',
  HalvardFog: 'I keep off the southeast side.\nThere is a reef, and it is hungry.',
  ArriveFirst: 'The snow is falling without a sound.',

  // Linnea, who studies the aurora.
  LinneaHello: 'Oh! A visitor.\nI am Linnea. I study the aurora.{clear}Or I would, if there were one.\nIt went out along with the lamp.',
  LinneaLamps: 'Three stone lanterns stand on this\nisle, and the great lamp on top.{clear}Whenever I light one, something\nblows it out again.{clear}I do not think it is the wind.',
  LinneaAsk: 'You have strong Pokémon with you.\nWould you try the lanterns?',
  LinneaNo: 'I would think twice as well.\nWarm yourself by the fire first.',
  LinneaYes: 'Take this lighter, then.{clear}One is on the reef, one in the wood\nand one deep in the cave.{clear}Signe kept them, in her day.\nHer house is up on the terrace.',
  LighterGot: '{var 0} borrowed\nLinnea’s lighter!',
  LinneaHint: 'Signe kept a log, all her life.\nHave you been to her house?',
  LinneaOne: 'One lantern is burning, and it has\nstayed lit! What did you do?',
  LinneaTwo: 'Two of them! I can see both\nfrom here.',
  LinneaThree: 'All three are burning!{clear}Something cracked, up by the stairs.\nIt sounded like ice.',
  Fire: 'The fire is warm.\nRest here for a while?',
  FireRested: 'The party is rested and well.',

  // Osvald, the old fisherman.
  Osvald: 'My brother had a boat. The Petrel.\nThis reef took the bottom off her.{clear}Every light on the isle was burning\nthat night.{clear}That is what I never understood.',
  OsvaldLit: 'So she lit the cave first.\nShe wanted him home sooner.{clear}Forty years I was angry with a lamp.',

  // Signe's house.
  LogCover: 'A log, in a neat hand.\nRead it?',
  LogOne: '“Reef, then wood, then cave.{clear}Steer for the newest light each time\nand the rocks stay behind you.{clear}In any other order, they do not.”',
  LogLast: 'The last page is dated in winter.{clear}“The Petrel is late. I have lit\nthe cave first.{clear}He will see it sooner.”{clear}Nothing is written after that.',
  Stove: 'The stove is lit. Linnea must keep\nit going.',
  ModelBoat: 'A little boat, carved from one piece\nof wood. PETREL, it says.',
  Bed: 'The bed is made. There is dust\non the blanket.',

  // The lanterns.
  LanternCold: 'A stone lantern.\nThere is still oil in it.',
  LanternAsk: 'A stone lantern.\nLight it?',
  LanternLit: 'The flame stands up straight,\nwithout a flicker.',
  LanternTook: 'The flame caught!',
  LanternOut: 'A cold breath passed by...{clear}Every lantern on the isle went out.',
  LanternAll: 'Far above, ice is breaking.',
  IceWall: 'A wall of ice, as clear as glass.\nIt is far too thick to break.',

  // The cave and what lies in it.
  Wreck: 'The ribs of a boat, held in the ice.\nPart of a name is left: ...TREL.{clear}The sea must have carried her in\nunder the rock.',

  // The summit.
  TowerDark: 'The door of the great lamp is\nfrozen shut.',
  SummitCold: 'It is colder here than the snow.',
  SummitGaze: 'She looks at the lamp, and then\nout to sea.',
  SummitWaits: 'She went back to the lamp.\nShe is still waiting.',
  SummitGone: 'She looked down at the three lights,\none after the other.{clear}Then there was only snow.',
  SummitCaught: 'Below, the three lights burn on,\none behind the other.',
  LampLights: 'High up in the tower, the great lamp\nbegan to burn!',
  LinneaSummit: 'Linnea: You did it! You...{clear}Oh.',
  LinneaSky: 'Linnea: ...I had forgotten that it\nmakes no sound at all.',
  LinneaGift: 'Linnea: I found this in the snow on\nmy first day here.{clear}It has the same light in it.\nI want you to have it.',
  LinneaStay: 'Linnea: I will be up here until it\nfades. Go down when you like.',
  Downstairs: 'You watched until the last of it\nfaded into the sky.',

  // Afterwards.
  LinneaAfterDay: 'It comes on most nights now.\nI sleep in the day, or I ought to.',
  LinneaAfterNight: 'Go up to the lamp and look north.\nI have run out of words for it.',
  LinneaTelescope: 'Look through the glass if you like.\nI have stopped, it is too close.',
  Telescope: 'Green light, folding slowly over\nthe sea...',
  TelescopeDay: 'Far away, a boat is heading home.',
  TowerLit: 'The great lamp is burning.\nYou can feel it through the door.',
  Nameplate: 'A plank, washed clean by the sea.\nPETREL.{clear}Someone has set it where the lamp\nshines on it.',
  VisitorMother: 'We came over from Snowpoint to see\nthe lights.{clear}The little one refuses to go to bed.',
  VisitorChild: 'I am going to stay awake until it\ncomes back!',
  Snowman: 'A snowman. It has been given\na very good hat.',
  Sign: 'NORTH: The Lamp\nWEST: The Wood   EAST: The Cave',
  NightVisit: 'She is watching the sky.\nShe does not turn around.',

  // The tideline, a find a day.
  TideFind: 'Something is lying at the tideline.',
  TideNone: 'The tide has not brought anything\nelse today.',

  // Trainers.
  AndersIntro: 'Nobody told me there would be\nno slope. Battle me instead!',
  AndersDefeat: 'Downhill from here!',
  AndersAfter: 'I carried these skis all the way up.\nI am not carrying them back.',
  AndersLit: 'Skiing by green light! I hit a tree,\nbut what a tree.',
  BrandIntro: 'Careful! The floor in there takes\nyour feet away. So will I!',
  BrandDefeat: 'Swept off my feet...',
  BrandAfter: 'On ice you only stop when something\nstops you. Look for the rocks first.',
  SolveigIntro: 'I heard someone had walked up here\nand lit the lamp. Was it you?',
  SolveigDefeat: 'Yes. It was you.',
  SolveigAfter: 'I train where I can see the sky.\nCome back any time.',
  SolveigAgain: 'The light is good tonight.\nOnce more?',
};
