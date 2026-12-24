/**
 * The demo's words (original): the story's lines, the intro, a few clearer menu words over the fixture's, and the
 * battle wording. Lines keep within the message box: two lines a page, `{clear}` for the next page.
 */
import type { Text } from '@opensinnoh/contracts';

/** Menu and intro words, replacing the fixture's (tools/fixtures/ui-texts.ts) where the demo wants plainer ones. */
export const UI_OVERRIDES: Record<string, string> = {
  RowanIntro_Text_HelloThere: 'Hello there!{clear}Welcome to Mossbrook, a small\nvillage at the edge of a grove.{clear}',
  RowanIntro_Text_MyNameRowan: 'I am Ilse, the village warden.{clear}Shall I tell you about this place?{clear}',
  RowanIntro_Text_InfoAnythingElse: 'Anything else you would like\nto hear?{clear}',
  RowanIntro_Text_AdventureInfo0: 'Companions live everywhere here.',
  RowanIntro_Text_AdventureInfo1: 'Talk to everyone you meet.',
  RowanIntro_Text_AdventureInfo2: 'Tall grass hides wild companions.',
  RowanIntro_Text_AdventureInfo3: 'Some folk will want to test\nyou. Show them your bond!',
  RowanIntro_Text_AdventureInfo4: 'Tired? Rest at home or the inn.',
  RowanIntro_Text_AdventureInfo5: 'And mind the old lantern.',
  RowanIntro_Text_WidelyInhabited: 'Creatures we call companions\nlive all around Mossbrook.{clear}',
  RowanIntro_Text_EndDialogue: 'Well then, {var 0}!{clear}Tonight is the Lantern Festival.\nOff you go!{clear}',
  RowanIntro_Text_SoYoure: 'Welcome, {var 0}!{clear}This is your oldest friend.{clear}',
  BattleStrings_Text_Fight: 'FIGHT',
  BattleStrings_Text_Bag: 'BAG',
  BattleStrings_Text_Pokemon: 'TEAM',
  BattleStrings_Text_Run: 'RUN',
  BattleStrings_Text_Ball: 'ORB',
  StartMenu_Text_Bag: 'BAG',
  StartMenu_Text_Save: 'SAVE',
  StartMenu_Text_Options: 'OPTIONS',
  StartMenu_Text_Pokedex: 'FIELD GUIDE',
  CommonStrings_Text_WouldYouLikeToSave: 'Would you like to save?',
  CommonStrings_Text_SavingDontTurnOffThePower: 'Saving...',
  CommonStrings_Text_PlayerSavedTheGame: '{var 0} saved the game.',
  MainMenuOptions_Text_Continue: 'CONTINUE',
  MainMenuOptions_Text_NewGame: 'NEW GAME',
  OpenSinnoh_Objective_Title: 'NEXT',
};

/** The battle texts' wording, plainer than the fixture's: foes are foes, moves are used, stats keep their names. */
export function battleWording(t: Text): Text {
  const stat: Record<string, string> = { Power: 'Attack', Guard: 'Defense', Pace: 'Speed', Spark: 'Sp. Atk', Ward: 'Sp. Def', aim: 'accuracy', dodge: 'evasion' };
  let text = t.text.replace(/^Rival /, 'The foe\'s ').replace(/\brival /g, 'the foe\'s ').replace(/ tries\n/, ' used\n');
  if (t.id.includes('Text_StatName_')) text = stat[text] ?? text;
  if (t.id.endsWith('WhatWillPokemonDo')) text = 'What will {var 0} do?';
  if (t.id.endsWith('GoPokemon')) text = 'Go! {var 0}!';
  if (t.id.endsWith('AWildPokemonAppeared')) text = 'A wild {var 0} appeared!{clear}';
  if (t.id.endsWith('GotAwaySafely')) text = 'Got away safely!{clear}';
  return { ...t, text };
}

export const STORY_TEXTS: Record<string, string> = {
  // the starter scene's bank (TEXT_BANK_CHOOSE_STARTER)
  Text_StarterIntro: 'Three companions wait\nin these lanterns.{clear}',
  Text_StarterAsk0: 'Mosslet, the moss companion!\nWill you take it?',
  Text_StarterAsk1: 'Emberkit, the spark companion!\nWill you take it?',
  Text_StarterAsk2: 'Dripling, the puddle companion!\nWill you take it?',
  Text_StarterBlank: ' ',
  Text_StarterPick: 'Which companion will\ngo with you?',
  Text_Class_Scout: 'Scout',

  // home
  Home_Text_Wake: 'Good morning, sleepyhead!{clear}Tonight is the Lantern Festival.\nRemember?{clear}But the old lantern in the square\ndidn\'t light last night.{clear}Warden Ilse is out there now.\nGo and see if you can help!',
  Home_Text_Mum1: 'Warden Ilse is in the square,\nby the old lantern.',
  Home_Text_Mum2: 'A companion of your own!{clear}The grove is north, past\nWindmeadow Path. Be careful!{clear}You both look tired.\nHave a little rest.',
  Home_Text_MumRested: 'There. All rested!',
  Home_Text_Mum3: 'You found the guardian?!{clear}Hurry to the square.\nEveryone is waiting!',
  Home_Text_Mum4: 'What a festival!{clear}Our little village glows\nbrighter than ever.',
  Home_Text_BlackOut: 'Oh, you\'re back!\nYou look worn out.{clear}Rest a while...\nThere, all better!',
  Common_Text_Bookshelf: 'Books about lanterns, moths\nand faraway towns.',
  Common_Text_Pc: 'A computer for keeping\ncompanions.',
  Common_Text_SprayWoreOff: 'The Calm Spray wore off.',
  Common_Text_Oh: 'Oh?',
  Common_Text_PoisonSpent: 'The poison has run its course.',

  // the village
  Village_Text_Sign: 'MOSSBROOK VILLAGE{clear}Where the old lantern\nkeeps watch.',
  Village_Text_CottageSign: 'WARDEN ILSE\'S COTTAGE',
  Village_Text_CottageDoor: 'The door is locked.{clear}A note: "Out by the lantern.\n- Ilse"',
  Village_Text_LanternDark: 'The old lantern.{clear}Its glass is cold and dark.',
  Village_Text_LanternLit: 'The old lantern glows with\na warm, steady light.',
  Village_Text_Gate: '{var 0}! Not that way!{clear}The path is full of wild\ncompanions. Come here first!',
  Village_Text_WardenCall: '{var 0}! Over here!',
  Village_Text_Warden1: 'Ah, {var 0}. Good timing.{clear}The old lantern went dark.\nIt never missed a festival.{clear}Every year Wickwing, the moth\nwho guards the Glimmer Grove,{clear}brings a spark to light it.\nThis year it never came.{clear}Someone must go to the grove.\nBut not alone.',
  Village_Text_Warden2: 'These three are looking for\na friend. Choose one!',
  Village_Text_WardenConfirm: 'Is this the one?',
  Village_Text_GotCompanion: '{var 0} got {var 2}!',
  Village_Text_FriendWants: '{var 1}: Wait, wait!\nI want one too!{clear}Hmm... no. I\'ll find my own\nin the meadow! Race you!',
  Village_Text_WardenItems: 'Ha! That one never sits still.{clear}Take these, too.',
  Village_Text_GotItems: '{var 0} got 5 Capture Orbs\nand 3 Tonics!',
  Village_Text_WardenSend: 'Weaken a wild companion,\nthen throw an orb.{clear}The grove lies north, past\nWindmeadow Path.{clear}Bring back the spark,\n{var 0}!',
  Village_Text_WardenWait: 'The Glimmer Grove is north,\nalong Windmeadow Path.{clear}Wickwing shows itself only\nto the brave and the kind.',
  Village_Text_WardenSpark: '{var 0}! Is that... a spark?{clear}',
  Village_Text_HoldSpark: '{var 0} held up the\nLantern Spark.',
  Village_Text_FriendBack: '{var 1}: Whoa! It\'s lit!\nYou did it, {var 0}!',
  Village_Text_WardenThanks: 'The festival can begin!{clear}Thank you, {var 0}.\nMossbrook will remember this.',
  Village_Text_TheEnd: 'Thank you for playing the\nOpenSinnoh demo!{clear}Every map, tune and creature\nhere was made from scratch.{clear}Stay as long as you like.\nTry the grove at night, too!',
  Village_Text_WardenAfter: 'Look at it glow!{clear}Thank you, {var 0}.\nCome back any time.',
  Village_Text_FriendBefore: '{var 1}: Hey, {var 0}!{clear}Ilse looks worried.\nLet\'s ask her what\'s wrong.',
  Village_Text_FriendAfter: '{var 1}: I almost caught a Skylet\non the way. Almost!',
  Village_Text_Bram: 'When I was a boy, I thought\nthe lantern lit itself.{clear}It was Wickwing all along.',
  Village_Text_BramAfter: 'Ahh, the old light.\nNow I can sleep easy.',
  Village_Text_Lina: 'The festival has sweets AND\nlanterns! I can\'t wait!',
  Village_Text_LinaCompanion: 'Is that your companion?\nIt\'s so cute!',
  Village_Text_LinaAfter: 'It\'s so bright!\nBest festival ever!',
  Village_Text_Hedda: 'The inn sells Capture Orbs.{clear}And the innkeeper rests your\ncompanions for free.',
  Village_Text_HeddaNight: 'Look at the stars...{clear}They say the grove glows\nat night.',
  Village_Text_Stargazer: 'At night, Glimmits drift out\nof the grove.{clear}They\'re shy. You\'ll find them\nin tall grass after dark.',

  // the inn
  Inn_Text_Welcome: 'Welcome to the Sleepy Moth!{clear}Shall I rest your companions?',
  Inn_Text_Rested: 'All rested!\nCome back any time.',
  Inn_Text_Bye: 'Sleep well, then!',
  Inn_Text_Clerk: 'Hello! Need supplies\nfor the road?',
  Inn_Text_Traveler: 'I came all this way for the\nLantern Festival.{clear}I hope it lights tonight...',
  Inn_Text_TravelerAfter: 'It lit! It was worth\nthe long walk.',

  // Windmeadow Path
  Route_Text_Sign: 'WINDMEADOW PATH{clear}North: Glimmer Grove\nSouth: Mossbrook Village',
  Route_Text_GroveSign: 'GLIMMER GROVE{clear}Please walk softly.',
  Route_Text_Pia: 'Skylets love sunny days.\nListen to them sing!',
  Route_Text_PiaNight: 'Shh... see the little lights\nin the grass? Glimmits!',
  Route_Text_Gus: 'The grove is just north.{clear}It\'s darker in there. If your\ncompanion gets tired, head home.',
  Route_Text_Item: '{var 0} found a Tonic!',
  Text_ScoutBefore: 'Halt! Scouts train every day.\nShow me what you\'ve got!',
  Text_ScoutDefeat: 'Okay, okay! You win!',
  Text_ScoutAfter: 'Keep your companion close\nin the tall grass.',

  // the grove
  Grove_Text_Tablet: 'Words carved in the stone:{clear}"When the lantern sleeps,\nthe moth of the grove wakes."',
  Grove_Text_Shrine: 'An old stone carved with\na lantern. It feels warm.',
  Grove_Text_Appears: 'A soft light flutters down\nfrom the old stone...{clear}It\'s Wickwing!\nIt wants to test you!',
  Grove_Text_Waits: 'Wickwing waits on the stone,\nglowing softly.',
  Grove_Text_Caught: 'Wickwing glows warmly\ninside the orb.',
  Grove_Text_Won: 'Wickwing settles, its light\nsteady again.{clear}It flutters up into the trees...',
  Grove_Text_Spark: 'A warm spark drifts down into\n{var 0}\'s hands.',
  Grove_Text_GotSpark: '{var 0} got the Lantern Spark!',
  Grove_Text_Home: 'Bring the spark home\nto Mossbrook!',

  // the start menu's objective
  Objective_Warden: 'Find Warden Ilse in the square.',
  Objective_Grove: 'Find Wickwing in Glimmer Grove.',
  Objective_Lantern: 'Bring the spark to the lantern.',
  Objective_Explore: 'Enjoy the Lantern Festival!',
};
