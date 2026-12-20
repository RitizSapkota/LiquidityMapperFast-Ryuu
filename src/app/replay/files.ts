/**
 * Ryuu (2026-12-20, owner: "Yes for footprint and CVD"): a replay older than what the page's source holds gets its footprint, CVD and delta
 * from Binance's public daily trade files (shared/vision.ts), read in a worker (files.worker.ts) for the hours being replayed and no others:
 * from an hour before the replay's start up to an hour or two ahead of the moment shown, on as it plays. Binance's markets only (spot from its
 * spot files, the perpetual from its USD-M files): no other venue publishes such files, and the replay bar says so (`note`).
 *
 * It sits on the source as the older history does (archive/chart-history.ts): the footprint and the flow's minutes are answered from the files
 * before the hour the source's own recording runs whole from (`split`, as the older history finds it; never where the older history answers),
 * and from the source after. Live, or with the Office switch off (`flag_replayfiles`), every question goes to the source as before.
 */
import { t } from '../i18n.ts';
import { switchedOff } from '../guide/announce.ts';
import { TIMEFRAMES } from '../../shared/series.ts';
import { DAY_MS, visionInstrument, type VisionInstrument } from '../../shared/vision.ts';
import type { FlowMinutesFrame } from '../../shared/flow.ts';
import type { DataSource, FootprintResponse } from '../source.ts';
import { mergeFootprint, mergeMinutes } from './files-merge.ts';
import type { FilesDay, FilesIn, FilesOut, FootprintArgs } from './files-protocol.ts';

const MINUTE = 60_000, HOUR = 3_600_000;
/** The source's sums an hour over this far back find where its own recording runs whole from. */
const REACH_MS = 8 * 24 * HOUR;
/** An hour with this many minutes recorded is a whole one (as the older history counts it). */
const WHOLE = 55;
const SUMS_STEP = 1_000_000;
/** How often that is looked up again. */
const SPLIT_MS = 60_000;
/** Read from this long before the replay's start, and this far ahead of the moment shown (twice as far at 60× and 300×). */
const BEFORE_MS = HOUR, AHEAD_MS = HOUR;
/** New rows are told to the panes at most this often (each tells them to ask again). */
const CHANGE_MS = 1_500;

export const replayFilesOn = (): boolean => !switchedOff('replayfiles');

export interface ReplayFilesOptions {
  /** A market's connector unit (coins per listed unit), for the coin on the chart. */
  unitOf(id: string): number;
  /** Where the older history (a membership's) begins, or null: the files never answer from there on. */
  olderFirst(): number | null;
  /** Whether a market is shown now (its venue on, inside the Spot / Perp filter); all are when absent. */
  shown?(id: string): boolean;
  /** The worker; tests and an environment without workers pass none (nothing is read then). */
  worker?: () => Worker | null;
}

type Note = { text: string; tip: string; state: 'reading' | 'ready' | 'missing' | 'failed' | 'none' } | null;

export class ReplayFiles {
  /** Rows came in over [from, to): what the panes hold of that stretch is asked for again. `all`: everything (a replay began or ended). */
  onChange: (from: number, to: number, all: boolean) => void = () => undefined;

  readonly #own: { footprint: DataSource['footprint']; flowMinutes: DataSource['flowMinutes'] | undefined };
  #worker: Worker | null = null;
  #q = 0;
  #asked = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  #generation = 0;
  #days: FilesDay[] = [];
  /** The replay's start, while one runs with the files on. */
  #from: number | null = null;
  /** The markets the chart asks about (the last footprint or flow question), of those the files hold. */
  #insts = new Map<string, VisionInstrument>();
  /**
   * Every market the panes asked about in this replay, Binance or not. The line says what is there from those still shown (their venue on,
   * inside the Spot / Perp filter: `options.shown`), so a market switched off since no longer counts (Tester, 2026-12-20).
   */
  #seen = new Set<string>();
  #shown(id: string): boolean { return this.options.shown ? this.options.shown(id) : true; }
  /** Whether the markets shown include some the files do not hold (other venues). */
  #others(): boolean { for (const id of this.#seen) if (!this.#insts.has(id) && this.#shown(id)) return true; return false; }
  /** The Binance markets asked about and shown. */
  #live(): Map<string, VisionInstrument> {
    const out = new Map<string, VisionInstrument>();
    for (const [id, inst] of this.#insts) if (this.#shown(id)) out.set(id, inst);
    return out;
  }
  #split: { at: number; hour: Promise<number>; value: number } | null = null;
  #wanted = { from: 0, to: 0, markets: '' };
  #changeAt = 0; #changeTimer = 0; #changeSpan: [number, number] | null = null;
  #flowInstalled = false;

  constructor(private readonly source: DataSource, private readonly options: ReplayFilesOptions) {
    this.#own = { footprint: source.footprint.bind(source), flowMinutes: source.flowMinutes?.bind(source) };
    source.footprint = (inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority) => this.#footprint(inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority);
  }

  get active(): boolean { return this.#from !== null; }

  /** A replay began at `from` (or jumped there): the files are read from an hour before it. */
  start(from: number): void {
    if (!replayFilesOn()) { this.stop(); return; }
    const restart = this.#from === null || Math.abs(from - this.#from) > 0;
    this.#from = from;
    if (!this.#flowInstalled) {
      // The flow's minutes: the source's own where it has them (a server), the files before its recording.
      this.#own.flowMinutes = this.source.flowMinutes?.bind(this.source);
      this.source.flowMinutes = (ids, a, b) => this.#flowMinutes(ids, a, b);
      this.#flowInstalled = true;
    }
    if (restart) { this.#post({ t: 'reset' }); this.#days = []; this.#wanted = { from: 0, to: 0, markets: '' }; this.#split = null; this.onChange(-Infinity, Infinity, true); }
  }

  /** The replay jumped to `at`: inside what is read or being read it reads on; elsewhere it starts again from there (a jump of days reads no day between). */
  seek(at: number): void {
    if (this.#from === null) return;
    if (at >= this.#wanted.from && at <= this.#wanted.to + AHEAD_MS) return;
    this.start(at);
  }

  /** Back to live: every question goes to the source again, and what the files gave is let go. */
  stop(): void {
    if (this.#from === null) return;
    this.#from = null;
    if (this.#flowInstalled) {
      if (this.#own.flowMinutes) this.source.flowMinutes = this.#own.flowMinutes; else delete this.source.flowMinutes;
      this.#flowInstalled = false;
    }
    this.#post({ t: 'reset' }); this.#days = []; this.#insts.clear(); this.#seen.clear();
    this.onChange(-Infinity, Infinity, true);
  }

  /** The replay's moment moved (called a few times a second while it plays): the files are read on ahead of it. */
  tick(now: number, speed: number): void {
    if (this.#from === null) return;
    // Where the recording begins is worked out from whatever the panes ask about, Binance or not, so the line can say there is nothing.
    const asked = this.#seen.size;
    const split = this.#split?.value ?? -Infinity;
    if (!(split > -Infinity)) { if (asked) void this.#splitAt(); return; }
    const live = this.#live();
    if (!live.size) return;
    const from = Math.floor((this.#from - BEFORE_MS) / HOUR) * HOUR;
    const to = Math.min(split, Math.ceil((now + AHEAD_MS * (speed >= 60 ? 2 : 1)) / HOUR) * HOUR);
    if (!(to > from)) return;
    // A market the chart asks about since (the flow's ids come after the footprint's) is read too.
    const markets = [...live.keys()].sort().join(',');
    if (from === this.#wanted.from && to <= this.#wanted.to && markets === this.#wanted.markets) return;
    this.#wanted = { from, to: markets === this.#wanted.markets ? Math.max(to, this.#wanted.to) : to, markets };
    this.#post({ t: 'want', insts: [...live.values()], from, to: this.#wanted.to });
  }

  /** What the replay bar says of the footprint and CVD at `now`, or null when the source's own recording answers there. */
  note(now: number): Note {
    if (this.#from === null) return null;
    const split = this.#split?.value;
    if (split === undefined || now >= split) return null;
    const tip = t('Binance publishes each day\'s trades the next morning (UTC). A day is read from its start up to the replay\'s moment: for BTC about 1.4 MB an hour of the day for the perpetual and 0.9 MB for spot.');
    const live = this.#live();
    if (!live.size) return { state: 'none', tip, text: t('No footprint or CVD this far back: only Binance publishes trade files, and no Binance market is on.') };
    const day = Math.floor(now / DAY_MS) * DAY_MS, date = new Date(day).toISOString().slice(0, 10);
    const today = this.#days.filter(d => d.day === day && live.has(d.id));
    // A day's file comes out the next morning: a missing file for a day ended less than a day and a half ago is not out yet; an older one does
    // not exist for that market (a pair Binance did not list then).
    if (today.some(d => d.state === 'missing')) return { state: 'missing', tip, text: Date.now() < day + DAY_MS * 2.5 ? t('Binance has not published {date} yet: no footprint or CVD for that day.', { date }) : t('Binance has no trade file for {date} for this market: no footprint or CVD for that day.', { date }) };
    if (today.some(d => d.state === 'failed')) return { state: 'failed', tip, text: t('Binance\'s trade file for {date} could not be read; trying again.', { date }) };
    const behind = today.filter(d => d.state !== 'done' && d.reached < now);
    if (behind.length || today.length < live.size) {
      // How far the slowest market has read towards the moment shown.
      const slow = behind.length ? Math.min(...behind.map(d => d.reached)) : day;
      const pct = Math.max(0, Math.min(99, Math.floor((slow - day) / Math.max(1, now - day) * 100)));
      const mb = (today.reduce((s, d) => s + d.bytes, 0) / 1e6).toFixed(1);
      return { state: 'reading', tip, text: t('Reading Binance\'s trades for {date}: {pct}% of the way ({mb} MB)', { date, pct: String(pct), mb }) };
    }
    return { state: 'ready', tip, text: this.#others() ? t('Footprint and CVD: Binance only here (its daily files); other venues publish none.') : t('Footprint and CVD from Binance\'s daily trade files.') };
  }

  /**
   * The footprint and CVD at `now`, for the replay bar's line: the source's own recording ('recorded'), Binance's files for every market on
   * ('files') or for the Binance ones only ('some'), still being read ('reading'), none ('none'); null while not known (no replay, or where
   * the recording begins not worked out yet).
   */
  flowAt(now: number): 'recorded' | 'files' | 'some' | 'reading' | 'none' | null {
    if (this.#from === null) return null;
    const split = this.#split?.value;
    if (split === undefined) return null;
    if (now >= split) return 'recorded';
    const n = this.note(now);
    if (!n) return 'recorded';
    // A read that failed is tried again (the line says so): the chip says it is being read, not that there is none (Tester, 2026-12-20).
    return n.state === 'ready' ? (this.#others() ? 'some' : 'files') : n.state === 'reading' || n.state === 'failed' ? 'reading' : 'none';
  }

  // ---- The worker -----------------------------------------------------------------------------------------------------------------

  #ensureWorker(): Worker | null {
    if (this.#worker) return this.#worker;
    const make = this.options.worker ?? (() => { try { return new Worker(new URL('./files.worker.ts', import.meta.url), { type: 'module' }); } catch { return null; } });
    const w = make();
    if (!w) return null;
    w.onmessage = (e: MessageEvent<FilesOut>) => this.#heard(e.data);
    this.#worker = w;
    return w;
  }
  #post(m: FilesIn): void { if (m.t === 'reset' && !this.#worker) return; this.#ensureWorker()?.postMessage(m); }
  #ask<T>(m: { t: 'footprint'; args: FootprintArgs } | { t: 'minutes'; ids: string[]; from: number; to: number }): Promise<T> {
    const w = this.#ensureWorker();
    if (!w) return Promise.reject(new Error('no worker'));
    const q = ++this.#q;
    return new Promise<T>((ok, no) => { this.#asked.set(q, { ok: ok as (v: unknown) => void, no }); w.postMessage({ ...m, q } as FilesIn); });
  }
  #heard(m: FilesOut): void {
    if (m.t === 'answer' || m.t === 'error') {
      const a = this.#asked.get(m.q); if (!a) return;
      this.#asked.delete(m.q);
      if (m.t === 'answer') a.ok(m.result); else a.no(new Error(m.message));
      return;
    }
    if (m.generation < this.#generation) return;
    this.#generation = m.generation;
    const before = new Map(this.#days.map(d => [`${d.id}|${d.day}`, d.reached]));
    this.#days = m.days;
    let lo = Infinity, hi = -Infinity;
    for (const d of m.days) { const was = before.get(`${d.id}|${d.day}`) ?? d.day; if (d.reached > was) { lo = Math.min(lo, was); hi = Math.max(hi, d.reached); } }
    if (hi > lo) this.#changed(Math.floor(lo / MINUTE) * MINUTE, Math.ceil(hi / MINUTE) * MINUTE);
  }
  /** New rows over [from, to), told at most every CHANGE_MS. */
  #changed(from: number, to: number): void {
    this.#changeSpan = this.#changeSpan ? [Math.min(this.#changeSpan[0], from), Math.max(this.#changeSpan[1], to)] : [from, to];
    const wait = CHANGE_MS - (Date.now() - this.#changeAt);
    if (wait > 0) { if (!this.#changeTimer) this.#changeTimer = window.setTimeout(() => { this.#changeTimer = 0; const span = this.#changeSpan; if (span) this.#changed(span[0], span[1]); }, wait); return; }
    // The span is told now: a timer still set for it has nothing left to tell (it spread null: Tester, 2026-12-20).
    if (this.#changeTimer) { clearTimeout(this.#changeTimer); this.#changeTimer = 0; }
    const [a, b] = this.#changeSpan; this.#changeSpan = null; this.#changeAt = Date.now();
    if (this.#from !== null) this.onChange(a, b, false);
  }

  // ---- Where the source's own recording begins ----------------------------------------------------------------------------------------

  /** The hour from which the source answers whole (archive/chart-history.ts `#split`), never after where the older history begins. */
  #splitAt(): Promise<number> {
    const now = Date.now();
    if (!this.#split || now - this.#split.at >= SPLIT_MS) {
      const from = Math.floor((now - REACH_MS) / HOUR) * HOUR, ids = [...this.#seen].join(',');
      const hour = this.#own.footprint(ids, '1h', from, Math.ceil(now / HOUR) * HOUR, SUMS_STEP, [], undefined, false, true, 'high').then(answer => {
        const held = new Set(answer.bars.filter(b => (b.minutes ?? 0) >= WHOLE).map(b => b.t));
        if (!held.size) return Math.floor(now / HOUR) * HOUR;
        const last = Math.max(...held);
        let first = last;
        if (this.source.kind === 'server') first = Math.min(...held); else while (held.has(first - HOUR)) first -= HOUR;
        return first + (first < last ? HOUR : 0);
      }, () => Math.floor(now / HOUR) * HOUR).then(h => { const older = this.options.olderFirst(); return older !== null ? Math.min(h, older) : h; });
      const entry = { at: now, hour, value: this.#split?.value ?? -Infinity };
      void hour.then(v => { entry.value = v; });
      this.#split = entry;
    }
    return this.#split.hour;
  }

  /** The chart's markets the files hold (from the question's ids); every id asked is remembered for the line. */
  #note(ids: readonly string[]): string[] {
    for (const id of ids) this.#seen.add(id);
    const mine: string[] = [];
    for (const id of ids) {
      const inst = visionInstrument(id, this.options.unitOf(id));
      if (inst) { mine.push(id); if (!this.#insts.has(id)) this.#insts.set(id, inst); }
    }
    return mine;
  }

  // ---- The questions ---------------------------------------------------------------------------------------------------------------

  async #footprint(...args: Parameters<DataSource['footprint']>): Promise<FootprintResponse> {
    const [inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority] = args, tfMs = TIMEFRAMES[tf];
    if (this.#from === null || !tfMs || !(to > from)) return this.#own.footprint(...args);
    const mine = this.#note(inst.split(',').filter(Boolean));
    if (!mine.length) return this.#own.footprint(...args);
    const split = await this.#splitAt();
    if (from >= split) return this.#own.footprint(...args);
    const ask: FootprintArgs = { ids: mine, from, to: Math.min(to, split), tfMs, rowStep, cuts: [...(cuts ?? [])], venues: venues === true, sums: sums === true, ...(budget ? { budget } : {}) };
    let older: FootprintResponse;
    try { older = await this.#ask<FootprintResponse>({ t: 'footprint', args: ask }); }
    catch { return this.#own.footprint(...args); }
    if (to <= split) return { ...older, from: older.from ?? from };
    const own = await this.#own.footprint(inst, tf, split, to, rowStep, cuts, budget, venues, sums, priority);
    // The source answered only its newest part: the rest is asked for next, as before.
    if (own.from !== undefined && own.from > split) return own;
    return mergeFootprint(older, own);
  }

  async #flowMinutes(ids: string[], from: number, to: number): Promise<FlowMinutesFrame> {
    const start = Math.floor(from / MINUTE) * MINUTE, end = Math.ceil(to / MINUTE) * MINUTE;
    const own = (a: number, b: number): Promise<FlowMinutesFrame> => this.#own.flowMinutes ? this.#own.flowMinutes(ids, a, b) : Promise.resolve({ from: a, to: b, instruments: [] });
    if (this.#from === null) return own(start, end);
    const mine = this.#note(ids);
    if (!mine.length) return own(start, end);
    const split = await this.#splitAt();
    if (start >= split) return own(start, end);
    const older = await this.#ask<FlowMinutesFrame>({ t: 'minutes', ids: mine, from: start, to: Math.min(end, split) }).catch(() => ({ from: start, to: end, instruments: [] }));
    if (end <= split) return { from: start, to: end, instruments: older.instruments };
    return mergeMinutes(older, await own(split, end), start, end, split);
  }
}
