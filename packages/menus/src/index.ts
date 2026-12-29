/**
 * Headless menu models (contracts 0.11 `CreateApp`, 0.12 battle bag and party, 0.13 storage, naming): the
 * game hosts them next to the VM, the app draws their `AppView`. Each app is a stack of screens driven by
 * the field's `InputFrame`.
 */
import type { AppHost, AppModel, CreateApp, Registries, StubLog } from '@opensinnoh/contracts';
import { menuContext } from './context.ts';
import { battleBagScreen, battlePartyScreen, lessonBagScreen } from './battle.ts';
import { trainerCardScreen } from './card-dex.ts';
import { evolutionScreen } from './evolution.ts';
import { martScreen } from './mart.ts';
import { caughtEntryScreen } from './pokedex.ts';
import { namingScreen } from './naming.ts';
import { partyScreen } from './party.ts';
import { AppStack } from './stack.ts';
import { optionsScreen, startMenu } from './start-menu.ts';
import { MenuText } from './strings.ts';
import { storageScreen } from './storage.ts';
import { summaryScreen } from './summary.ts';
import { hatchScreen } from './hatch.ts';
import { libraryTvScreen } from './library-tv.ts';
import { hallOfFamePcScreen, hallOfFameRecordScreen } from './hall-of-fame.ts';
import { leagueCreditsScreen } from './league-credits.ts';
import { creditsScreen } from './credits.ts';
import { rowanIntroScreen, type RowanIntroOptions } from './rowan-intro.ts';
import { oakIntroScreen, type OakIntroOptions } from './oak-intro.ts';
import { bagScreen } from './bag.ts';
import { moveReminderScreen } from './move-reminder.ts';
import { tradeScreen } from './trade.ts';
import { easyChatScreen } from './easy-chat.ts';
import { mysteryGiftScreen, type MysteryGiftOptions } from './mystery-gift.ts';
import { itemWheelScreen } from './item-wheel.ts';
import { poffinCookingApp } from './poffin-cooking.ts';
import { poffinCaseScreen } from './poffin-case.ts';
import { miningScreen } from './mining.ts';
import { undergroundMenu, undergroundVendor } from './underground.ts';
import { undergroundTrapScreen } from './ug-trap.ts';
import { undergroundBaseScreen } from './ug-base.ts';
import { undergroundPcScreen } from './ug-pc.ts';
import { contestScreen } from './contest/contest.ts';
import { contestPhotoScreen } from './contest/photo.ts';
import { galleryDressUpScreen, galleryPhotoScreen } from './gallery.ts';
import { capsuleEditorScreen } from './capsule-editor.ts';
import { mailboxScreen } from './mailbox.ts';
import { withShopCamera } from './shop-camera.ts';
import { sealMartScreen } from './seal-mart.ts';
import { decorMartScreen } from './decor-mart.ts';
import { factoryScreen, hallBoardScreen } from './frontier.ts';
import { slotsScreen } from './slots.ts';
import { scratchOffScreen } from './scratch-off.ts';
import { journalScreen } from './journal.ts';
import { diplomaScreen } from './diploma.ts';
import { apricornBoxScreen } from './apricorn-box.ts';
import { townMapScreen } from './town-map.ts';
import { castleScreen } from './frontier-castle.ts';
import { arcadeScreen } from './frontier-arcade.ts';
import { frontierRecordsScreen } from './frontier-records.ts';

export const createApp: CreateApp = (request, deps) => {
  const ctx = menuContext(deps);
  switch (request.app) {
    case 'start-menu':
      return new AppStack(startMenu(ctx), { app: 'start-menu' });
    case 'mart':
      return new AppStack(withShopCamera(ctx, 'seals' in request ? sealMartScreen(ctx, request) : 'goods' in request ? decorMartScreen(ctx, request) : martScreen(ctx, request)), { app: 'mart' });
    case 'bag-select':
      return new AppStack(request.lesson ? lessonBagScreen(ctx, request) : battleBagScreen(ctx, request), { app: 'bag-select', item: null, target: null });
    case 'party-select':
      return new AppStack(battlePartyScreen(ctx, request), { app: 'party-select', slot: null });
    case 'party':
      return new AppStack(partyScreen(ctx, request.mode === 'use' ? { kind: 'use', item: request.item } : { kind: request.mode }), { app: 'party', slot: null });
    case 'party-order':
      return new AppStack(partyScreen(ctx, { kind: 'order', count: request.count, ...(request.hall ? { hall: true as const } : {}), ...(request.castle ? { castle: true as const } : {}) }), { app: 'party-order', order: null });
    case 'storage':
      return new AppStack(storageScreen(ctx, request.mode), { app: 'storage' });
    case 'pokedex-entry':
      return new AppStack(caughtEntryScreen(ctx, request), { app: 'pokedex-entry' });
    case 'signature':
      return new AppStack(trainerCardScreen(ctx, 'signature'), { app: 'signature' });
    case 'naming':
      return new AppStack(namingScreen(ctx, request, (name) => ({ close: { app: 'naming', name } }), () => ctx.host.options().autoLowercase === 0), { app: 'naming', name: null });
    case 'daycare-select':
      return new AppStack(partyScreen(ctx, { kind: 'daycare' }), { app: 'daycare-select', slot: null });
    case 'hatch':
      return new AppStack(hatchScreen(ctx, request.slot), { app: 'hatch', nickname: null });
    case 'library-tv':
      return new AppStack(libraryTvScreen(), { app: 'library-tv' });
    case 'journal':
      return new AppStack(journalScreen(ctx, request.opened), { app: 'journal' });
    case 'diploma':
      return new AppStack(diplomaScreen(ctx, request.national), { app: 'diploma' });
    case 'town-map':
      return new AppStack(townMapScreen(ctx, () => undefined, () => 'pop', request.wall ? 'wall' : 'item'), { app: 'town-map' });
    case 'hall-of-fame':
      return new AppStack(request.mode === 'record' ? hallOfFameRecordScreen(ctx) : hallOfFamePcScreen(ctx, request.league), { app: 'hall-of-fame' });
    case 'credits':
      return new AppStack(request.league === undefined ? creditsScreen(ctx, request.skippable) : leagueCreditsScreen(ctx, request.league, request.skippable), { app: 'credits' });
    case 'bag-pick':
      return new AppStack(bagScreen(ctx, { kind: 'pick', pocket: request.pocket, done: (item) => ({ close: { app: 'bag-pick', item } }) }), { app: 'bag-pick', item: null });
    case 'move-reminder':
      return new AppStack(moveReminderScreen(ctx, { ...request, done: (learned) => ({ close: { app: 'move-reminder', learned } }) }), { app: 'move-reminder', learned: false });
    case 'trade':
      return new AppStack(tradeScreen(ctx, request, () => ({ close: { app: 'trade' } })), { app: 'trade' });
    case 'evolution':
      return new AppStack(evolutionScreen(ctx, request, (evolved) => ({ close: { app: 'evolution', evolved } })), { app: 'evolution', evolved: false });
    case 'easy-chat':
      return new AppStack(easyChatScreen(ctx, request.words, (words) => ({ close: { app: 'easy-chat', words } })), { app: 'easy-chat', words: null });
    case 'mystery-gift':
      return new AppStack(mysteryGiftScreen({ registries: deps.registries, state: deps.state, date: () => deps.host.clock().date, host: deps.host, log: deps.log }, (changed) => ({ close: { app: 'mystery-gift', changed } })), { app: 'mystery-gift', changed: false });
    case 'item-wheel':
      return new AppStack(itemWheelScreen(ctx), { app: 'item-wheel', item: null });
    case 'poffin-cooking':
      return new AppStack(poffinCookingApp(ctx), { app: 'poffin-cooking' });
    case 'poffin-case':
      return new AppStack(poffinCaseScreen(ctx, () => ({ close: { app: 'poffin-case' } })), { app: 'poffin-case' });
    case 'apricorn-box':
      return new AppStack(apricornBoxScreen(ctx, request.item, () => ({ close: { app: 'apricorn-box' } })), { app: 'apricorn-box' });
    case 'mining':
      return new AppStack(miningScreen(ctx, request.spot), { app: 'mining', dug: false });
    case 'ug-menu':
      return new AppStack(undergroundMenu(ctx), { app: 'ug-menu', goUp: false });
    case 'ug-vendor':
      return new AppStack(undergroundVendor(ctx, request.vendor), { app: 'ug-vendor' });
    case 'ug-trap':
      return new AppStack(undergroundTrapScreen(ctx, request.trap), { app: 'ug-trap', trap: request.trap, escaped: false });
    case 'ug-base':
      return new AppStack(undergroundBaseScreen(ctx, request.prompt), { app: 'ug-base', prompt: request.prompt, answer: 'no' });
    case 'ug-pc':
      return new AppStack(undergroundPcScreen(ctx), { app: 'ug-pc', decorated: false });
    case 'contest-select':
      return new AppStack(partyScreen(ctx, { kind: 'contest', rank: request.rank, type: request.type }), { app: 'contest-select', slot: null });
    case 'contest':
      return new AppStack(contestScreen(ctx), { app: 'contest' });
    case 'contest-photo':
      return new AppStack(contestPhotoScreen(ctx, request.slot), { app: 'contest-photo' });
    case 'gallery-dress-up':
      return new AppStack(galleryDressUpScreen(ctx, request.slot, request.first), { app: 'gallery-dress-up', saved: false });
    case 'gallery-photo':
      return new AppStack(galleryPhotoScreen(ctx, request.slot), { app: 'gallery-photo' });
    case 'capsule-editor':
      return new AppStack(capsuleEditorScreen(ctx), { app: 'capsule-editor' });
    case 'mailbox':
      return new AppStack(mailboxScreen(ctx), { app: 'mailbox' });
    case 'factory':
      return new AppStack(factoryScreen(ctx, request), request.mode === 'rent' ? { app: 'factory', picks: [] } : { app: 'factory', swap: null });
    case 'hall-board':
      return new AppStack(hallBoardScreen(ctx, request), { app: 'hall-board', cell: request.cursor });
    case 'slots':
      return new AppStack(slotsScreen(ctx, request), { app: 'slots', coins: ctx.state.coins, streak: 0, rounds: 0 });
    case 'scratch-off':
      return new AppStack(scratchOffScreen(ctx, request), { app: 'scratch-off', won: [] });
    case 'castle':
      return new AppStack(castleScreen(ctx, request), { app: 'castle', party: request.party, opponents: request.opponents, unlocked: request.unlocked, slot: 0 });
    case 'arcade':
      return new AppStack(arcadeScreen(ctx, request), { app: 'arcade', effect: 30, cursor: 0, random: 0 });
    case 'frontier-records':
      return new AppStack(frontierRecordsScreen(ctx, request), { app: 'frontier-records' });
    case 'summary-teach':
      return new AppStack(summaryScreen(ctx, { party: () => request.party ?? deps.state.party, slot: request.slot, mode: { kind: 'teach', move: request.move, confirm: !!request.party, done: (forget) => ({ close: { app: 'summary-teach', forget } }) } }), { app: 'summary-teach', forget: null });
  }
};

/**
 * Mystery Gift without a running game (the title's MYSTERY GIFT, over the save's state): the same model the game
 * opens for replays (`mystery-gift`). It closes after a gift is received or on EXIT; the title writes the save.
 */
export function createMysteryGift(options: MysteryGiftOptions): AppModel {
  return new AppStack(mysteryGiftScreen(options, (changed) => ({ close: { app: 'mystery-gift', changed } })), { app: 'mystery-gift', changed: false });
}

/**
 * OPTIONS without a game (the title's Options entry): the same model the start menu opens, over the device's options.
 * It closes (a result) when the player leaves it. The result is the start menu's: no app reads it.
 */
export function createOptions(registries: Registries, host: Pick<AppHost, 'options' | 'setOption'>, log: StubLog): AppModel {
  const text = new MenuText(registries);
  return new AppStack(optionsScreen({ registries, text, host: host as AppHost, log }), { app: 'start-menu' });
}

/**
 * Rowan's intro (the title's NEW GAME, before a game state exists): the DS intro with the naming keyboard; its
 * result is the names and gender the new game starts with.
 */
export function createRowanIntro(options: RowanIntroOptions): AppModel {
  return new AppStack(rowanIntroScreen(options, (r) => ({ close: { app: 'rowan-intro', ...r } })), { app: 'rowan-intro', names: { player: '', rival: '' }, gender: 'male' });
}

export { INTRO_TEXT, type IntroLook, type IntroQuestion, type RowanIntroOptions } from './rowan-intro.ts';

/** Oak's intro (HeartGold's NEW GAME, `NewGame.intro: 'oak'`): closes with the player's name and gender. */
export function createOakIntro(options: OakIntroOptions): AppModel {
  return new AppStack(oakIntroScreen(options, (r) => ({ close: { app: 'oak-intro', ...r } })), { app: 'oak-intro', names: { player: '', rival: '' }, gender: 'male' });
}
export { OAK_INTRO_TEXT, timeOfDayMessage, type OakIntroOptions } from './oak-intro.ts';
export { competitionRounds } from './contest/contest.ts';
export { CAPSULE_BUTTONS, listSlotAt } from './capsule-editor.ts';
export { createContestRound } from './contest/rounds.ts';
export { actingRound } from './contest/acting.ts';
export * as actingRules from './contest/acting-rules.ts';
export { contestPicture } from './contest/picture.ts';
export { MENU_TEXT, MenuText, plainPages, plainText, type MenuKey } from './strings.ts';
export { REPEAT_DELAY, REPEAT_EVERY } from '@opensinnoh/core';
export { moveCursor, takeOne } from './stack.ts';
export { BODY_SHAPES, dexLists, numericalRows, searchDex, NO_QUERY, TYPED_NAME, type DexEntry, type DexQuery } from './pokedex.ts';
export { areaLayers, PAINTED } from './pokedex-area.ts';
export { EVOLUTION_STRINGS } from './evolution.ts';
export { OPENSINNOH_CARD } from './credits.ts';
export { DISCARD_TICKS, RECEIVE_TICKS, SEARCH_TICKS, type MysteryGiftOptions } from './mystery-gift.ts';
export { GIFT_CODE_PROMPT } from './naming.ts';
export { ParticleSystem } from './particles.ts';
export { createPoketch } from './poketch/system.ts';
export { calcDigit, calcEval, calcText, calcZero, type CalcValue } from './poketch/tools.ts';
export { cellPosition, cellZone, flyLocationAt, foundHidden, locationCell, namedCell, routeDots, startCell, townMapScreen, unlockedLocations } from './town-map.ts';
export { printJournalPage } from './journal.ts';
export { currentObjective } from './objective.ts';

import { CONTEXT_TEXTS } from './context.ts';
import { EASY_CHAT_MESSAGES } from './easy-chat.ts';
import { MYSTERY_GIFT_MESSAGES } from './mystery-gift.ts';
import { INTRO_TEXT } from './rowan-intro.ts';
import { MENU_TEXT_NAMES } from './strings.ts';
/** Every Platinum message name the menus check in a base pack (tools/names/hgss.ts pairs them with HeartGold's). */
export const menuTextNames = (): string[] => [...new Set([...MENU_TEXT_NAMES, ...CONTEXT_TEXTS, ...INTRO_TEXT, ...EASY_CHAT_MESSAGES, ...MYSTERY_GIFT_MESSAGES])];
