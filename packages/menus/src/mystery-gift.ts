/**
 * Mystery Gift (decomp main_menu/mystery_gift_app.c and wonder_cards_app.c) from the title's main menu. "Welcome to
 * Mystery Gift!" over RECEIVE GIFT, CHECK CARD (with a Wonder Card saved) and EXIT. RECEIVE GIFT asks for a gift code
 * on the naming keyboard: our addition in place of the DS's wireless, Wi-Fi and friend reception. Then the DS's own
 * steps: "Searching for a gift…", the Wonder Card with "Receive this gift?", "Receiving your gift…", and "The gift has
 * been received! Please pick up your gift from the deliveryman in any Poké Mart.", after which the DS returns to the
 * title. Refusals are the DS's messages: no gift for the code (NoGiftsToBeFound), already received
 * (AlreadyReceivedCantGetAnotherOne), no free card slot (OutOfRoomForWonderCards), the deliveryman's slots full
 * (DeliveryManOverloaded). CHECK CARD shows the saved cards, one at a time (up and down, and left and right): A opens a
 * card's list, where INFO turns it over to the gift's description and TRASH throws it away (a gift not picked up goes with
 * it). A gift just received shows its card once before the title.
 * Sounds (mystery_gift_app.c, wonder_cards_app.c, main_menu_util.c MainMenuUtil_ListMenuCursorCB): SE_CONFIRM on a
 * list's cursor move, choice and cancel, and when "no gift" shows; SEQ_SE_DP_UG_020 when the gift is received;
 * SEQ_SE_DP_CARD2 on another card and on turning a card over; SEQ_SE_DP_SAVE once a trashed card is saved away.
 */
import { bySharedSource, forLanguage, type Button, type Id } from '@opensinnoh/core';
import { MYSTERY_GIFTS, type AppHost, type GameState, type MysteryGiftId, type MysteryGiftView, type Registries, type StubLog } from '@opensinnoh/contracts';
import { cardGiftPending, gameLanguage, giftForCode, giftReceivable, GIFT_CODE_LENGTH, mysteryGiftOf, receiveGift, trashCard } from '@opensinnoh/services';
import { TEXT_SPEED } from '@opensinnoh/text';
import { menuSe } from './context.ts';
import { Dialog } from './dialog.ts';
import { namingScreen } from './naming.ts';
import { MENU_WORDS } from './own-words/index.ts';
import { moveCursor, tapIndex, type Screen, type Step } from './stack.ts';
import { MenuText } from './strings.ts';

type Input = { button: Button } | { tap: string };

/** Sequence numbers (SDAT): SE_CONFIRM, SEQ_SE_DP_CARD2, SEQ_SE_DP_SAVE, SEQ_SE_DP_UG_020. */
const SE_CONFIRM = 1500;
const SE_CARD = 1536;
const SE_SAVE = 1563;
const SE_RECEIVED = 1572;

const M = (name: string) => `MysteryGiftMenu_Text_${name}`;
const TEXT = {
  welcome: M('Welcome'),
  searching: M('SearchingForGift'),
  receiveThis: M('ReceiveThisGift'),
  receiving: M('ReceivingGiftDontTurnOff'),
  received: M('GiftReceivedPickUpInPokeMart'),
  receiveGift: M('ReceiveGift'),
  checkCard: M('CheckCard'),
  exit: M('Exit_MysteryGift'),
  yes: M('Yes_MysteryGift'),
  no: M('No_MysteryGift'),
  overloaded: M('DeliveryManOverloaded'),
  already: M('AlreadyReceivedCantGetAnotherOne'),
  none: M('NoGiftsToBeFound'),
  noCardRoom: M('OutOfRoomForWonderCards'),
  wonderCard: M('WonderCard'),
  pickUp: M('PleasePickUpInPokeMart'),
  receivedBefore: M('AlreadyReceivedBefore'),
  dateReceived: M('DateReceived'),
  info: M('Info'),
  trash: M('Trash'),
  exitCards: M('Exit_WonderCards'),
  dateTemplate: M('DateTemplate'),
  throwAway: M('ThrowCardAway'),
  notPickedUp: M('HaventReceivedGiftYet'),
  discarding: M('DiscardingDontTurnOff'),
} as const;
export const MYSTERY_GIFT_MESSAGES = Object.values(TEXT);

/** How long the waits show, in 30 Hz ticks (the DS's search and save take about this long). */
export const SEARCH_TICKS = 60;
export const RECEIVE_TICKS = 90;
export const DISCARD_TICKS = 30;
/** How tall a card stands at each tick as it turns over (RunFlipAnimFrame, every second frame): the old side goes, the new one comes. */
const TURN = { going: [0.93, 0.73, 0.39, 0.14, 0.04], coming: [0.04, 0.14, 0.57] };

export interface MysteryGiftOptions {
  registries: Registries;
  /** The save's state; receiving and trashing edit its `mysteryGift`. */
  state: GameState;
  /** Today (yyyy-mm-dd): the received date on the card. */
  date(): string;
  /** The sound effects go to `host.sound` (none: silent, as in headless replays). */
  host: Pick<AppHost, 'sound'>;
  log: StubLog;
}

export function mysteryGiftScreen(o: MysteryGiftOptions, close: (changed: boolean) => Step): Screen {
  const t = new MenuText(o.registries, MYSTERY_GIFT_MESSAGES);
  const ctx = { registries: o.registries, text: t, host: o.host, log: o.log };
  const se = (n: number) => menuSe(ctx, n);
  // Decomp MysteryGiftApp: the messages print fast whatever the option; the cards' question is drawn at once.
  const dialog = new Dialog({ yes: t.message(TEXT.yes), no: t.message(TEXT.no), sound: se, speed: () => (mode.kind === 'cards' ? TEXT_SPEED.instant : TEXT_SPEED.fast) });
  const titles = forLanguage(gameLanguage(o.registries), MENU_WORDS).wonderCards;
  const mg = () => mysteryGiftOf(o.state);
  const cards = () => mg().cards.flatMap((c, slot) => (c ? [slot] : []));
  const speciesId = (n: number): Id => {
    const s = bySharedSource(o.registries.species, n);
    if (!s) throw new Error(`mystery gift: no species ${n}`);
    return s.id;
  };

  /**
   * A card: `list` open over it, `received` just now (its one press leaves), and `turn`, the ticks since it began to
   * turn to the other side.
   */
  type Card = { kind: 'cards'; index: number; face: 'front' | 'back'; list: boolean; received: boolean; turn: number | null };
  type Mode = { kind: 'menu' } | { kind: 'wait'; text: string; ticks: number; card: Card | null; then: () => Step } | { kind: 'offer'; gift: MysteryGiftId } | Card;
  let mode: Mode = { kind: 'menu' };
  let cursor = 0;
  /** A gift was received or a card trashed: the save is written on the way out. */
  let changed = false;

  const mainEntries = () => [TEXT.receiveGift, ...(cards().length ? [TEXT.checkCard] : []), TEXT.exit];
  const cardEntries = [TEXT.info, TEXT.trash, TEXT.exitCards];
  const toMenu = (): Step => {
    mode = { kind: 'menu' };
    cursor = 0;
    return;
  };
  const wait = (text: string, ticks: number, then: () => Step): Step => {
    mode = { kind: 'wait', text, ticks, card: mode.kind === 'cards' ? mode : null, then };
    return;
  };

  const card = (index: number): Card => ({ kind: 'cards', index, face: 'front', list: false, received: false, turn: null });

  /** The code the naming screen returned; `resume` searches for it. */
  let pendingCode: string | null = null;
  const search = (code: string): Step =>
    wait(t.message(TEXT.searching), SEARCH_TICKS, () => {
      const gift = giftForCode(code);
      if (!gift) {
        se(SE_CONFIRM);
        return dialog.say(t.printMessage(TEXT.none), toMenu, { press: 1500 });
      }
      const can = giftReceivable(o.state, gift);
      if (can !== 'ok') return dialog.say(t.printMessage(can === 'already' ? TEXT.already : can === 'cards' ? TEXT.noCardRoom : TEXT.overloaded), toMenu);
      mode = { kind: 'offer', gift };
      return dialog.confirm(t.printMessage(TEXT.receiveThis), (yes) => {
        if (!yes) return toMenu();
        return wait(t.message(TEXT.receiving), RECEIVE_TICKS, () => {
          receiveGift(o.state, gift, o.date());
          changed = true;
          se(SE_RECEIVED);
          return dialog.say(
            t.printMessage(TEXT.received),
            () => {
              const slot = mg().cards.findIndex((c) => c?.gift === gift);
              mode = { ...card(cards().indexOf(slot)), received: true };
            },
            { press: 1500 },
          );
        });
      });
    });

  /** A list's cursor move: SE_CONFIRM when it moved. */
  const moveTo = (next: number) => {
    if (next !== cursor) se(SE_CONFIRM);
    cursor = next;
  };

  const choose = (): Step => {
    se(SE_CONFIRM);
    const entry = mainEntries()[cursor]!;
    if (entry === TEXT.exit) return close(changed);
    if (entry === TEXT.checkCard) {
      mode = card(0);
      return;
    }
    return {
      push: namingScreen(ctx, { app: 'naming', kind: 'gift-code', initial: '', maxLength: GIFT_CODE_LENGTH, gender: o.state.gender, pokemon: null }, (code) => {
        pendingCode = code;
        return 'pop';
      }),
    };
  };

  const turnOver = (m: Card): Step => {
    se(SE_CARD);
    m.turn = 0;
    return;
  };

  const cardInput = (m: Card, b: Button): Step => {
    const press = b === 'a' || b === 'b';
    if (m.turn !== null) return;
    if (m.received) return press ? close(changed) : undefined;
    if (m.face === 'back') return press ? turnOver(m) : undefined;
    if (!m.list) {
      if (press) {
        se(SE_CONFIRM);
        if (b === 'b') return toMenu();
        cursor = 0;
        m.list = true;
        return;
      }
      if (b !== 'up' && b !== 'down' && b !== 'left' && b !== 'right') return;
      const n = cards().length;
      const index = (m.index + (b === 'left' || b === 'up' ? n - 1 : 1)) % n;
      if (index !== m.index) se(SE_CARD);
      m.index = index;
      return;
    }
    if (b === 'up' || b === 'down') return void moveTo(moveCursor(cursor, cardEntries.length, 1, b));
    if (!press) return;
    se(SE_CONFIRM);
    const entry = b === 'b' ? TEXT.exitCards : cardEntries[cursor]!;
    if (entry !== TEXT.trash) {
      m.list = false;
      return entry === TEXT.info ? turnOver(m) : undefined;
    }
    const slot = cards()[m.index]!;
    return dialog.confirm(
      t.printMessage(cardGiftPending(o.state, slot) ? TEXT.notPickedUp : TEXT.throwAway),
      (yes) => {
        if (!yes) return;
        return wait(t.message(TEXT.discarding), DISCARD_TICKS, () => {
          trashCard(o.state, slot);
          changed = true;
          se(SE_SAVE);
          if (!cards().length) return toMenu();
          mode = { ...card(Math.min(m.index, cards().length - 1)), list: true };
          cursor = 0;
          return;
        });
      },
      1,
    );
  };

  const cardView = (m: Card, alone: boolean): MysteryGiftView['card'] => {
    const slots = cards();
    const slot = slots[m.index]!;
    const { gift, received } = mg().cards[slot]!;
    const words = titles[gift];
    const [y, month, d] = received.split('-').map(Number) as [number, number, number];
    const { going, coming } = TURN;
    // Once the old side is gone the new one shows.
    const turned = m.turn !== null && m.turn >= going.length;
    const face = turned ? (m.face === 'front' ? 'back' : 'front') : m.face;
    return {
      label: t.message(TEXT.wonderCard),
      title: words.title,
      species: speciesId(MYSTERY_GIFTS[gift].species),
      status: t.message(cardGiftPending(o.state, slot) ? TEXT.pickUp : TEXT.receivedBefore),
      date: [t.message(TEXT.dateReceived), t.message(TEXT.dateTemplate, String(y), t.month(month - 1), String(d))],
      description: words.description,
      face,
      height: m.turn === null ? 1 : [...going, ...coming][m.turn]!,
      index: m.index,
      count: slots.length,
      alone,
    };
  };

  return {
    view(): MysteryGiftView {
      const m = mode;
      const base = { app: 'mystery-gift' as const, menu: null, offer: null, card: null, message: dialog.message(), yesNo: dialog.yesNo() };
      const list = (texts: string[]) => (dialog.active ? null : { entries: texts.map((e) => ({ label: t.message(e) })), cursor });
      if (m.kind === 'wait') return { ...base, card: m.card && cardView(m.card, false), message: { text: m.text, waiting: false, dial: true } };
      if (m.kind === 'offer') return { ...base, offer: titles[m.gift].title };
      if (m.kind === 'cards') {
        const alone = !m.list && !m.received && m.turn === null && m.face === 'front';
        return { ...base, menu: m.list ? list(cardEntries) : null, card: cardView(m, alone), message: base.message ?? (m.list ? { text: t.message(TEXT.wonderCard), waiting: false } : null) };
      }
      return { ...base, menu: list(mainEntries()), message: base.message ?? { text: t.message(TEXT.welcome), waiting: false } };
    },
    tick(): Step {
      const m = mode;
      if (m.kind === 'cards' && m.turn !== null && ++m.turn === TURN.going.length + TURN.coming.length) {
        m.turn = null;
        m.face = m.face === 'front' ? 'back' : 'front';
        m.list = m.face === 'front';
      }
      if (m.kind !== 'wait') return;
      if (--m.ticks > 0) return;
      mode = { kind: 'menu' };
      return m.then();
    },
    resume(): Step {
      // Back from the code entry: search for its gift, or the menu again (nothing entered).
      const code = pendingCode;
      pendingCode = null;
      return code === null ? toMenu() : search(code);
    },
    dialog,
    input(i: Input): Step {
      if (mode.kind === 'wait') return;
      if (dialog.active) return dialog.input(i);
      const m = mode;
      if ('tap' in i) {
        if (i.tap === 'back') return this.input({ button: 'b' });
        if (m.kind === 'cards' && !m.list && i.tap.startsWith('card')) return cardInput(m, i.tap === 'card' ? 'a' : i.tap === 'card:prev' ? 'up' : 'down');
        const n = tapIndex(i.tap, 'menu');
        if (n === null) return;
        if (m.kind === 'cards' && m.list && n >= 0 && n < cardEntries.length) return (cursor = n), cardInput(m, 'a');
        if (m.kind === 'menu' && n >= 0 && n < mainEntries().length) return (cursor = n), choose();
        return;
      }
      if (m.kind === 'cards') return cardInput(m, i.button);
      if (m.kind !== 'menu') return;
      const b = i.button;
      if (b === 'up' || b === 'down') moveTo(moveCursor(cursor, mainEntries().length, 1, b));
      else if (b === 'a') return choose();
      else if (b === 'b') {
        se(SE_CONFIRM);
        return close(changed);
      }
      return;
    },
  };
}
