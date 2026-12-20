/**
 * Ryuu (2026-12-20, owner: "trading tools stay usable for practice"): practice trades in a replay. Market orders filled at the price the
 * replay shows, a taker fee on each fill, one position per page (long, short or flat) with its average entry, and the round trips it makes.
 * Nothing is sent anywhere and nothing is saved: it is a practice sheet for the replay, gone with the page.
 *
 * The maths: a fill on the position's side (or from flat) adds at a volume-weighted average entry; a fill against it closes up to the
 * position's size at (price - entry) x size x side, and what is left over opens the other way at the fill's price. A round trip ends when the
 * position is flat again (or flips); its result is its price profit less every fee paid while it was open (the opening fills', the closing
 * fill's share). Going back in a replay takes back the fills made after the moment shown (`rewind`).
 */

export type PracticeSide = 1 | -1;
export interface PracticeFill { t: number; side: PracticeSide; qty: number; price: number; fee: number }
/** One round trip, from the fill that opened it to the one that made the position flat (or flipped it). */
export interface PracticeTrade { from: number; to: number; side: PracticeSide; qty: number; entry: number; exit: number; gross: number; fees: number; net: number }
interface OpenTrade { from: number; side: PracticeSide; qty: number; entry: number; gross: number; fees: number; exitValue: number; exitQty: number }
export interface PracticeBook {
  /** Coins held: above 0 long, below 0 short. */
  pos: number;
  /** The average entry of what is held (0 when flat). */
  avg: number;
  /** Price profit of everything closed, before fees. */
  realized: number;
  /** Every fee paid. */
  fees: number;
  fills: readonly PracticeFill[];
  trades: readonly PracticeTrade[];
  open: OpenTrade | null;
}

/** Binance USD-M futures' standard taker fee (0.05%), the default a practice fill pays. */
export const PRACTICE_FEE = 0.0005;
/** Sizes smaller than this share of a fill are rounding, not a position. */
const EPS = 1e-9;

export const emptyBook = (): PracticeBook => ({ pos: 0, avg: 0, realized: 0, fees: 0, fills: [], trades: [], open: null });

/** Put one fill on the book (the fill as it was made: its fee already worked out). */
export function applyFill(book: PracticeBook, f: PracticeFill): PracticeBook {
  if (!(f.qty > 0) || !(f.price > 0)) return book;
  const fills = [...book.fills, f], trades = [...book.trades];
  let { pos, avg, realized, open } = book;
  const fees = book.fees + f.fee, held = Math.abs(pos), sign = Math.sign(pos);
  if (held <= EPS * f.qty || sign === f.side) {
    // Opening or adding: the average entry weighted by size.
    const qty = held + f.qty;
    avg = held <= EPS * f.qty ? f.price : (held * avg + f.qty * f.price) / qty;
    pos = f.side * qty;
    open = open && held > EPS * f.qty ? { ...open, qty: open.qty + f.qty, entry: avg, fees: open.fees + f.fee } : { from: f.t, side: f.side, qty: f.qty, entry: f.price, gross: 0, fees: f.fee, exitValue: 0, exitQty: 0 };
    return { pos, avg, realized, fees, fills, trades, open };
  }
  // Against the position: close up to its size, then open the rest the other way.
  const closeQty = Math.min(f.qty, held), pnl = closeQty * (f.price - avg) * sign, feeClose = f.fee * closeQty / f.qty;
  realized += pnl;
  const o: OpenTrade = open ?? { from: f.t, side: sign as PracticeSide, qty: held, entry: avg, gross: 0, fees: 0, exitValue: 0, exitQty: 0 };
  const now: OpenTrade = { ...o, gross: o.gross + pnl, fees: o.fees + feeClose, exitValue: o.exitValue + closeQty * f.price, exitQty: o.exitQty + closeQty };
  const left = held - closeQty;
  if (left > EPS * held) return { pos: sign * left, avg, realized, fees, fills, trades, open: now };
  trades.push({ from: now.from, to: f.t, side: now.side, qty: now.qty, entry: now.entry, exit: now.exitValue / now.exitQty, gross: now.gross, fees: now.fees, net: now.gross - now.fees });
  const rest = f.qty - closeQty;
  if (rest > EPS * f.qty) return { pos: f.side * rest, avg: f.price, realized, fees, fills, trades, open: { from: f.t, side: f.side, qty: rest, entry: f.price, gross: 0, fees: f.fee - feeClose, exitValue: 0, exitQty: 0 } };
  return { pos: 0, avg: 0, realized, fees, fills, trades, open: null };
}

/**
 * A market order of `usd` at `price` at the moment `t`, paying `feeRate` of its value. An order against the position is counted at the
 * position's entry price up to its size (selling the $1,000 bought closes it whole, whatever the price did since); dollars beyond that
 * open the other way at `price`.
 */
export function trade(book: PracticeBook, side: PracticeSide, usd: number, price: number, t: number, feeRate = PRACTICE_FEE): PracticeBook {
  if (!(usd > 0) || !(price > 0)) return book;
  const held = Math.abs(book.pos), against = held > 0 && Math.sign(book.pos) !== side;
  const heldUsd = against ? held * book.avg : 0;
  const qty = !against ? usd / price : usd <= heldUsd * (1 + EPS) ? Math.min(held, usd / book.avg) : held + (usd - heldUsd) / price;
  return applyFill(book, { t, side, qty, price, fee: qty * price * Math.max(0, feeRate) });
}

/** Close the whole position at `price` (nothing when flat). */
export function flatten(book: PracticeBook, price: number, t: number, feeRate = PRACTICE_FEE): PracticeBook {
  const held = Math.abs(book.pos);
  if (!(held > 0) || !(price > 0)) return book;
  return applyFill(book, { t, side: (book.pos > 0 ? -1 : 1), qty: held, price, fee: held * price * Math.max(0, feeRate) });
}

/** The book as it was at `t`: the fills made after it taken back (a replay moved back past them). */
export function rewind(book: PracticeBook, t: number): PracticeBook {
  if (!book.fills.some(f => f.t > t)) return book;
  return book.fills.filter(f => f.t <= t).reduce(applyFill, emptyBook());
}

/** The open position's profit at `price`, before the fee of closing it. */
export const unrealized = (book: PracticeBook, price: number): number => price > 0 && book.pos !== 0 ? book.pos * (price - book.avg) : 0;

export interface PracticeSummary {
  side: 'long' | 'short' | 'flat';
  qty: number;
  entry: number;
  /** The open position's profit now, before the fee of closing it. */
  open: number;
  realized: number;
  fees: number;
  /** Closed price profit less every fee, plus what is open now. */
  net: number;
  trades: number;
  wins: number;
  /** Share of round trips that made money after fees (null with none). */
  winRate: number | null;
  /** The deepest fall of the running total of closed round trips (after fees) from its peak, as a positive number. */
  maxDrawdown: number;
}

export function summary(book: PracticeBook, price: number): PracticeSummary {
  const open = unrealized(book, price), wins = book.trades.filter(x => x.net > 0).length;
  let run = 0, peak = 0, dd = 0;
  for (const x of book.trades) { run += x.net; peak = Math.max(peak, run); dd = Math.max(dd, peak - run); }
  return {
    side: book.pos > 0 ? 'long' : book.pos < 0 ? 'short' : 'flat', qty: Math.abs(book.pos), entry: book.avg, open, realized: book.realized, fees: book.fees,
    net: book.realized - book.fees + open, trades: book.trades.length, wins, winRate: book.trades.length ? wins / book.trades.length : null, maxDrawdown: dd,
  };
}
