/**
 * Ryuu Capital (2026-12-18): the US options calendar beside the GEX levels: the monthly and quarterly (triple witching) equity options
 * expiries, the VIX's settlements and CME's Bitcoin futures and options, with the holidays that move them a day early. All worked out
 * here, no feed: the exchanges' published rules.
 * - Equity options: the month's third Friday at the close, 16:00 New York; March, June, September and December are the quarterly ones.
 * - VIX: the Wednesday 30 days before the third Friday of the next month (from the business day before that Friday where it is a
 *   holiday), at the New York open, 09:30; a business day earlier where that Wednesday is a holiday.
 * - CME Bitcoin: the month's last Friday at 16:00 London; the business day before where it is a holiday in New York or London.
 */

export type CalKind = 'triple' | 'monthly' | 'vix' | 'cme';
export interface CalEvent { at: number; kind: CalKind; early: boolean }

const DAY = 86_400_000;
const ymd = (y: number, m: number, d: number): number => Date.UTC(y, m, d);
const dow = (t: number): number => new Date(t).getUTCDay();
/** The `n`th weekday `wd` (0 Sunday) of a month, or its last where `n` is -1 (dates at 00:00 UTC). */
function nthWeekday(y: number, m: number, wd: number, n: number): number {
  if (n < 0) { let t = ymd(y, m + 1, 0); while (dow(t) !== wd) t -= DAY; return t; }
  let t = ymd(y, m, 1); while (dow(t) !== wd) t += DAY; return t + (n - 1) * 7 * DAY;
}
/** Easter Sunday (Anonymous Gregorian algorithm). */
function easter(y: number): number {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1, day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}
/** A fixed-date holiday on a weekend is kept on the Friday before or the Monday after. */
const observed = (t: number): number => dow(t) === 6 ? t - DAY : dow(t) === 0 ? t + DAY : t;

/** The New York Stock Exchange's full-day holidays of a year. */
export function usHolidays(y: number): Set<number> {
  return new Set([observed(ymd(y, 0, 1)), nthWeekday(y, 0, 1, 3), nthWeekday(y, 1, 1, 3), easter(y) - 2 * DAY, nthWeekday(y, 4, 1, -1),
    observed(ymd(y, 5, 19)), observed(ymd(y, 6, 4)), nthWeekday(y, 8, 1, 1), nthWeekday(y, 10, 4, 4), observed(ymd(y, 11, 25))]);
}
/** London's bank holidays that close its markets around a month's end: Good Friday, Easter Monday, Christmas, Boxing Day, New Year. */
function ukHolidays(y: number): Set<number> {
  // Christmas on a Saturday is kept on the Monday, Boxing Day on the Tuesday; on a Sunday, Boxing Day on the Monday and Christmas on the
  // Tuesday; on a Friday, Boxing Day on the Monday.
  const xmas = ymd(y, 11, 25), x = dow(xmas);
  const xmasObs = x === 6 || x === 0 ? xmas + 2 * DAY : xmas, boxObs = x === 6 || x === 5 ? xmas + 3 * DAY : x === 0 ? xmas + DAY : xmas + DAY;
  return new Set([easter(y) - 2 * DAY, easter(y) + DAY, xmasObs, boxObs, observed(ymd(y, 0, 1))]);
}
const isHoliday = (t: number, sets: readonly Set<number>[]): boolean => sets.some(s => s.has(t));
const businessBefore = (t: number, sets: readonly Set<number>[]): number => {
  let d = t - DAY; while (dow(d) === 0 || dow(d) === 6 || isHoliday(d, sets)) d -= DAY; return d;
};

/** Whether New York (`us`) or London (`uk`) keeps summer time at `t` (the rules since 2007 and 1996). */
const usSummer = (t: number): boolean => {
  const y = new Date(t).getUTCFullYear();
  return t >= nthWeekday(y, 2, 0, 2) + 7 * 3600_000 && t < nthWeekday(y, 10, 0, 1) + 6 * 3600_000;
};
const ukSummer = (t: number): boolean => {
  const y = new Date(t).getUTCFullYear();
  return t >= nthWeekday(y, 2, 0, -1) + 3600_000 && t < nthWeekday(y, 9, 0, -1) + 3600_000;
};
/** A New York clock time on a day (00:00 UTC) in UTC ms. */
const nyTime = (day: number, h: number, m: number): number => day + (h + (usSummer(day + 12 * 3600_000) ? 4 : 5)) * 3600_000 + m * 60_000;
const londonTime = (day: number, h: number): number => day + (h - (ukSummer(day + 12 * 3600_000) ? 1 : 0)) * 3600_000;

/** Every event from `from` for `months` months, in time order. */
export function usOptionsCalendar(from: number, months = 6): CalEvent[] {
  const out: CalEvent[] = [], d0 = new Date(from), hol = new Map<number, Set<number>>(), uk = new Map<number, Set<number>>();
  const us = (y: number): Set<number> => { let s = hol.get(y); if (!s) hol.set(y, s = usHolidays(y)); return s; };
  const lon = (y: number): Set<number> => { let s = uk.get(y); if (!s) uk.set(y, s = ukHolidays(y)); return s; };
  for (let i = 0; i <= months; i++) {
    const y = d0.getUTCFullYear() + Math.floor((d0.getUTCMonth() + i) / 12), m = (d0.getUTCMonth() + i) % 12;
    // The month's third Friday, at the close.
    const third = nthWeekday(y, m, 5, 3), tHol = isHoliday(third, [us(y)]), tDay = tHol ? businessBefore(third, [us(y)]) : third;
    out.push({ at: nyTime(tDay, 16, 0), kind: m % 3 === 2 ? 'triple' : 'monthly', early: tHol });
    // VIX: 30 days before the next month's third Friday (or the business day before it).
    const ny = m === 11 ? y + 1 : y, nm = (m + 1) % 12, nextThird = nthWeekday(ny, nm, 5, 3);
    const base = isHoliday(nextThird, [us(ny)]) ? businessBefore(nextThird, [us(ny)]) : nextThird;
    let vix = base - 30 * DAY; const vHol = isHoliday(vix, [us(new Date(vix).getUTCFullYear())]);
    if (vHol) vix = businessBefore(vix, [us(new Date(vix).getUTCFullYear())]);
    out.push({ at: nyTime(vix, 9, 30), kind: 'vix', early: vHol || base !== nextThird });
    // CME Bitcoin: the month's last Friday, 16:00 London.
    const last = nthWeekday(y, m, 5, -1), sets = [us(y), lon(y)], cHol = isHoliday(last, sets), cDay = cHol ? businessBefore(last, sets) : last;
    out.push({ at: londonTime(cDay, 16), kind: 'cme', early: cHol });
  }
  return out.filter(e => e.at >= from).sort((a, b) => a.at - b.at);
}
