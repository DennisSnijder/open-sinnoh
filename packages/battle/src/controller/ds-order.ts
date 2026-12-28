/**
 * The order in which the DS tells a move (decomp battle_controller_player.c AfterMoveMessage … MoveEnd), made from the
 * sim's log, which resolves a move for all its targets at once and lets the fallen faint before recoil:
 *
 *   for each target, the fastest first: the hit, "A critical hit!", the effectiveness, what the hit caused, "Hit N
 *   time(s)!", recoil, then who fainted; after the last target the user of Explosion faints; then Life Orb and Shell
 *   Bell; and last the experience for every foe that fainted (`EXP_DUE`).
 *
 * A move that hits several times tells its effectiveness once, after its last hit. Some moves have an order, or say one
 * line for several, of their own (`ownOrder`), and what an uproar wakes wakes later (`uproarWakes`).
 */

import { WHY } from '../sim/reasons.ts';

/** Added after the faints of a move, or of one check at the turn's end: the experience for the foes that fell is due. */
export const EXP_DUE = '-opensinnohexp';

/** Lines that end a move's own: another action, a Pokémon coming out, the blank line before the turn's end, the result. */
export const ENDS = new Set(['move', '', 'cant', 'switch', 'drag', 'win', 'tie', '-opensinnohescape', '-opensinnohdisobey', 'upkeep', 'turn']);
const EFFECTIVENESS = new Set(['-supereffective', '-resisted']);

const source = (l: string[]) => l.find((x) => x.startsWith('[from] '))?.slice(7);

/** A line told after the hit it belongs to, though the sim logs it before: 0 the critical hit, 1 the effectiveness, 2 hanging on. */
export function afterHit(l: string[]): number | null {
  if (l[1] === '-crit') return 0;
  if (EFFECTIVENESS.has(l[1]!)) return 1;
  const hungOn = (l[1] === '-enditem' && l[3] === 'Focus Sash' && !source(l)) || (l[1] === '-activate' && (l[3] === 'item: Focus Band' || l[3] === 'move: Endure'));
  return hungOn ? 2 : null;
}

/** A move's hit on a Pokémon, or on its substitute. */
export const isHit = (l: string[]) => (l[1] === '-damage' && !source(l)) || (l[1] === '-activate' && /Substitute$/.test(l[3] ?? '') && l.includes('[damage]')) || (l[1] === '-end' && l[3] === 'Substitute');

/** The reasons (sim/reasons.ts) that stop a move; Memento's effect alone comes to nothing. */
const STOPS = new Set(['confusion', 'leechseed', 'Oblivious']);

/** A line that says a move does nothing to a target: missed, immune, protected, or what keeps its effect off. */
export const isBlocked = (l: string[]) => l[1] === '-immune' || l[1] === '-miss' || (l[1] === '-activate' && /Protect|Detect|move: (Safeguard|Mist|Ingrain)|ability: Suction Cups/.test(l[3] ?? '')) || (l[1] === WHY && STOPS.has(l[3]!));

/** A stat a move could not change: at its end already. */
export const isStuck = (l: string[]) => (l[1] === '-boost' || l[1] === '-unboost') && l[4] === '0';

/** The target a move's line is about. */
export const targetOf = (l: string[]) => (l[1] === '-miss' ? l[3]! : l[2]!);

/** The stat moves that say once that neither stat can change, and nothing of one that cannot while the other does. */
const STATS_AT_ONCE: Record<string, string> = { 'Bulk Up': '-boost', 'Calm Mind': '-boost', 'Cosmic Power': '-boost', 'Defend Order': '-boost', 'Dragon Dance': '-boost', Tickle: '-unboost' };
/** The moves whose first stat may be at its end without a word; they fail when nothing is left to do. */
const STATS_UNSAID = new Set(['Swagger', 'Flatter', 'Memento']);
const CRASHES = new Set(['Jump Kick', 'High Jump Kick']);
/** What a Pokémon comes out of by Rapid Spin, in order (decomp BtlCmd_RapidSpin). */
const SPUN_OFF = ['[partiallytrapped]', 'Leech Seed', 'Spikes', 'Toxic Spikes', 'Stealth Rock'];

/** A failure the sim gives no reason for. */
const isPlainFail = (l: string[]) => l[1] === '-fail' && !l[3];

/** Puts the lines `of` picks into the order `rank` gives, in the places they have. */
function reorder(lines: string[][], of: (l: string[]) => boolean, rank: (l: string[]) => number): string[][] {
  const sorted = lines.filter(of).sort((a, b) => rank(a) - rank(b));
  return lines.map((l) => (of(l) ? sorted.shift()! : l));
}

/** The reasons sim/reasons.ts logged, each in the place of what the sim says of it. */
function reasons(lines: string[][]): string[][] {
  const out: string[][] = [];
  /** A reason that stands for the move's plain failure, wherever that comes. */
  let failed = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const next = lines[i + 1];
    if (ENDS.has(l[1]!)) failed = false;
    if (failed && isPlainFail(l)) failed = false;
    else if (l[1] !== WHY) out.push(l);
    else if (l[3] === 'Rage') {
      // Rage tells its raise itself, after what else the hit did, and nothing at the top.
      if (next?.[1] !== '-boost' || next[2] !== l[2]) continue;
      i++;
      while (lines[i + 1]?.[2] === l[2] && ['-status', '-start', '-unboost'].includes(lines[i + 1]![1]!) && !source(lines[i + 1]!)) out.push(lines[++i]!);
      if (next[4] !== '0') out.push(l);
    } else if (l[3] === 'Oblivious' || l[3] === 'memento') {
      // Something else may stop the move first.
      if (!next || !(isPlainFail(next) || (next[1] === '-immune' && next.length === 3))) continue;
      out.push(l);
      i++;
    } else {
      out.push(l);
      failed = l[3] !== 'Inner Focus';
    }
  }
  return out;
}

/**
 * An uproar wakes a sleeper when it would move, or as the turn ends (decomp subscript_check_status_disruption's uproar
 * test, BattleControllerPlayer_CheckMonConditions); the sim wakes everyone at the hit.
 */
function uproarWakes(lines: string[][]): string[][] {
  const out = [...lines];
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i]![1] !== 'move' || out[i]![3] !== 'Uproar') continue;
    let n = 0;
    while (out[i + 1 + n]?.[1] === '-curestatus' && out[i + 1 + n]![3] === 'slp') n++;
    for (const cure of out.splice(i + 1, n).reverse()) {
      const at = out.findIndex((l, k) => k > i && ((l[2] === cure[2] && ['move', 'cant', 'faint'].includes(l[1]!)) || (l[3] === 'Uproar' && (l[1] === '-end' || l.includes('[upkeep]'))) || l[1] === 'turn'));
      if (out[at]?.[1] === 'faint') continue;
      out.splice(at < 0 ? out.length : at, 0, [...cure, '[from] move: Uproar']);
    }
  }
  return out;
}

/** What a Pokémon threw with Fling. */
export const isFlung = (l: string[] | undefined) => l?.[1] === '-enditem' && source(l) === 'move: Fling';

/** What some moves tell in an order, or in words, of their own (the decomp's scripts of each). */
function ownOrder(lines: string[][]): string[][] {
  const [move, ...rest] = lines as [string[], ...string[][]];
  const user = move[2]!;
  const name = move[3]!;
  if (CRASHES.has(name)) return lines.map((l) => (l[1] === '-damage' && l[2] === user && !source(l) ? [...l, '[from] crash'] : l));
  // Fling: what it throws, then the hit.
  if (rest.some(isFlung)) return [move, ...rest.filter(isFlung), ...rest.filter((l) => !isFlung(l))];
  // What Stockpile raised goes without a word.
  if (name === 'Spit Up' || name === 'Swallow') return lines.filter((l) => l[1] !== '-unboost' || l[2] !== user);
  if (name === 'Trick' || name === 'Switcheroo') return reorder(lines, (l) => l[1] === '-item', (l) => (l[2] === user ? 0 : 1));
  if (name === 'Rapid Spin') {
    const spun = lines.map((l) => (l[1] === '-end' && l[2] === user && l.includes('[partiallytrapped]') ? [...l, '[from] move: Rapid Spin'] : l));
    return reorder(spun, (l) => source(l) === 'move: Rapid Spin', (l) => SPUN_OFF.findIndex((x) => l.includes(x)));
  }
  const once = STATS_AT_ONCE[name];
  const stuck = rest.filter(isStuck);
  if (!stuck.length || (!once && !STATS_UNSAID.has(name))) return lines;
  const others = rest.filter((l) => !isStuck(l));
  if (others.some((l) => l[1]!.endsWith('boost') || l[1] === '-start' || isBlocked(l))) return [move, ...others];
  return [move, once ? ['', once, stuck[0]![2]!, 'stats', '0'] : ['', '-fail', user], ...others.filter((l) => !isPlainFail(l))];
}

/** Each hit's own lines right after it. */
function hitsFirst(lines: string[][]): string[][] {
  const out: string[][] = [];
  let held: string[][] = [];
  const release = (of: (l: string[]) => boolean) => {
    out.push(...held.filter(of).sort((a, b) => afterHit(a)! - afterHit(b)!));
    held = held.filter((l) => !of(l));
  };
  for (const l of lines) {
    if (afterHit(l) !== null) {
      held.push(l);
      continue;
    }
    if (ENDS.has(l[1]!)) release(() => true);
    out.push(l);
    if (isHit(l)) release((h) => h[2] === l[2]);
  }
  release(() => true);
  return out;
}

/** What a Pokémon goes through before its own move (confusion, love, waking up): no longer the move before. A berry's cure is still its. */
const beforeMove = (l: string[], move: string) =>
  !source(l)?.startsWith('item: ') &&
  ((l[1] === '-activate' && (l[3] === 'confusion' || l[3] === 'move: Attract')) ||
    (l[1] === '-end' && l[3] === 'confusion') ||
    (l[1] === '-damage' && source(l) === 'confusion') ||
    (l[1] === '-curestatus' && (l[3] === 'slp' || l[3] === 'frz') && l.includes('[msg]') && move !== 'Wake-Up Slap'));

/** One move's lines, from its `move` line on. `rank`: a battler's place in the turn's speed order. */
function moveOrder(lines: string[][], rank: (ident: string) => number): string[][] {
  const [move, ...rest] = lines as [string[], ...string[][]];
  const user = move[2]!;
  const hits = rest.filter((l) => isHit(l) && l[2] !== user);
  const targets = [...new Set([...hits, ...rest.filter(isBlocked)].map(targetOf))].filter((t) => t && t !== user);
  const faints = new Map(rest.filter((l) => l[1] === 'faint').map((l) => [l[2]!, l]));
  if (targets.length < 2 && !faints.size && hits.length < 2) return lines;

  // Several hits on one target: only the last says how effective it was.
  const last = new Map(rest.filter((l) => EFFECTIVENESS.has(l[1]!)).map((l) => [l[2]!, l]));
  const told = rest.filter((l) => l[1] !== 'faint' && (!EFFECTIVENESS.has(l[1]!) || last.get(l[2]!) === l));
  const orb = (l: string[]) => l[2] === user && (source(l) === 'item: Life Orb' || source(l) === 'item: Shell Bell');
  // Destiny Bond's line names its holder, Grudge's the attacker.
  const fate = (l: string[]) => l[1] === '-activate' && (l[3] === 'move: Destiny Bond' || l[3] === 'move: Grudge');
  const bonds = told.filter((l) => fate(l) && l[3] === 'move: Destiny Bond');
  const grudges = told.filter((l) => fate(l) && l[3] === 'move: Grudge');
  const body = told.filter((l) => !orb(l) && !fate(l));

  const out = [move];
  /** A Pokémon faints: its Destiny Bond takes the attacker first (decomp subscript_faint_check_destiny_bond), then its Grudge. */
  const faint = (who: string) => {
    const line = faints.get(who);
    if (!line) return;
    faints.delete(who);
    const bond = bonds.find((l) => l[2] === who);
    if (bond) {
      out.push(bond);
      faint(user);
    }
    if (who !== user) out.push(...grudges.splice(0));
    out.push(line);
  };
  const bySpeed = (a: string, b: string) => rank(a) - rank(b);
  if (targets.length < 2) {
    out.push(...body);
    // Recoil or the target's ability may fell the user beside the target; Explosion's user falls after it.
    const struck = body.some((l) => l[1] === '-damage' && l[2] === user && source(l));
    for (const who of [...faints.keys()].filter((w) => w !== user || struck).sort(bySpeed)) faint(who);
  } else {
    // A line is its target's (or of what the target's ability or item did to the user); the rest frame them.
    const group = (l: string[]) => [targetOf(l), l.find((x) => x.startsWith('[of] '))?.slice(5)].find((t) => t && targets.includes(t)) ?? null;
    const first = body.findIndex((l) => group(l) !== null);
    out.push(...body.slice(0, first));
    for (const t of targets.sort(bySpeed)) {
      out.push(...body.filter((l) => group(l) === t));
      faint(t);
    }
    out.push(...body.slice(first).filter((l) => group(l) === null));
  }
  out.push(...told.filter(orb));
  const fell = rest.some((l) => l[1] === 'faint');
  for (const who of [...faints.keys()].sort(bySpeed)) faint(who);
  if (fell) out.push(['', EXP_DUE]);
  return out;
}

/**
 * The sim's log lines in the DS's order, without the log's private copies (`split`: the line comes twice, both exact; of a
 * hint to one side the second is empty: Fire Fang through Wonder Guard).
 */
export function dsOrder(log: string[][], rank: (ident: string) => number): string[][] {
  const lines = hitsFirst(uproarWakes(reasons(log.filter((l, i) => l.length > 1 && l[1] !== 'split' && l[1] !== 'debug' && log[i - 1]?.[1] !== 'split'))));
  const out: string[][] = [];
  for (let i = 0; i < lines.length; ) {
    if (lines[i]![1] === 'move') {
      const move = lines[i]![3]!;
      let end = i + 1;
      while (end < lines.length && !ENDS.has(lines[end]![1]!)) end++;
      let struck = i;
      for (let k = i + 1; k < end; k++) if (isHit(lines[k]!)) struck = k;
      const next = lines.slice(struck + 1, end).findIndex((l) => beforeMove(l, move));
      if (next >= 0) end = struck + 1 + next;
      out.push(...moveOrder(ownOrder(lines.slice(i, end)), rank));
      i = end;
      continue;
    }
    const line = lines[i++]!;
    out.push(line);
    if (line[1] === 'faint' && lines[i]?.[1] !== 'faint') out.push(['', EXP_DUE]);
  }
  return out;
}
