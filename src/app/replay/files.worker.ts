/**
 * Ryuu (2026-12-20): Binance's daily trade files read for a replay (shared/vision.ts), off the page's thread: a day's file is some 3 million
 * rows. Each market's days are read in order, from the start of the day, only as far as the page asks (`want`), and the reading stays open
 * where it stopped so the replay reads on from there. Questions are answered from what is in.
 */
import { DAY_MS, VisionBook, VisionDayReader, VisionMissing, type VisionInstrument } from '../../shared/vision.ts';
import type { FilesIn, FilesOut, FilesDay } from './files-protocol.ts';

let book = new VisionBook();
/** Each market's days being read, by `id|day`. */
let readers = new Map<string, { reader: VisionDayReader; until: number; state: FilesDay['state']; running: boolean; failedAt?: number }>();
/** A day whose reading failed is tried again after this long (from its start: the rows in already are skipped by their id). */
const RETRY_MS = 20_000;
let abort = new AbortController();
let generation = 0;

const post = (m: FilesOut, transfer: Transferable[] = []): void => { (self as unknown as { postMessage(message: FilesOut, transfer: Transferable[]): void }).postMessage(m, transfer); };

/** How the days are going, at most every 400 ms while rows come in (a day's reading posts every text piece otherwise). */
let lastPost = 0, postTimer = 0;
function report(now = false): void {
  if (!now && performance.now() - lastPost < 400) { if (!postTimer) postTimer = self.setTimeout(() => { postTimer = 0; report(true); }, 400) as unknown as number; return; }
  lastPost = performance.now();
  const days: FilesDay[] = [];
  for (const [key, r] of readers) {
    const at = key.lastIndexOf('|'), p = r.reader.progress;
    days.push({ id: key.slice(0, at), day: Number(key.slice(at + 1)), state: r.state, reached: Number.isFinite(p.reached) ? p.reached : Number(key.slice(at + 1)), bytes: p.bytes, total: p.total });
  }
  post({ t: 'days', generation, days });
}

/** Read `inst`'s days over [from, to) in order: one market's days one after another, the next once the one before has reached its end. */
async function readMarket(inst: VisionInstrument, from: number, to: number, gen: number): Promise<void> {
  for (let day = Math.floor(from / DAY_MS) * DAY_MS; day < to && gen === generation; day += DAY_MS) {
    const key = `${inst.id}|${day}`;
    let r = readers.get(key);
    if (!r) { r = { reader: new VisionDayReader(inst, day, undefined, abort.signal), until: 0, state: 'reading', running: false }; readers.set(key, r); }
    r.until = Math.max(r.until, Math.min(to, day + DAY_MS));
    if (r.state === 'missing' || r.state === 'done') continue;
    if (r.state === 'failed') {
      if (performance.now() - (r.failedAt ?? 0) < RETRY_MS) return;
      r.reader = new VisionDayReader(inst, day, undefined, abort.signal);
    }
    if (r.running) return;   // the reading under way reads on to the new `until` (asked each piece)
    r.running = true; r.state = 'reading'; report(true);
    const held = r;
    try {
      const p = await held.reader.read(() => held.until, rows => { if (gen === generation) { book.add(rows); book.reached(inst.id, rows[rows.length - 1]!.sourceTimestamp); report(); } });
      if (gen !== generation) return;
      book.settle();
      held.state = p.done ? 'done' : 'paused';
    } catch (error) {
      if (gen !== generation) return;
      held.state = error instanceof VisionMissing ? 'missing' : 'failed';
      if (held.state === 'failed') { held.failedAt = performance.now(); held.reader.close(); }
      report(true);
      return;
    } finally { held.running = false; }
    report(true);
    if (held.state !== 'done') return;   // stopped where the replay is: the next day is not wanted yet
  }
}

self.onmessage = (e: MessageEvent<FilesIn>): void => {
  const m = e.data;
  switch (m.t) {
    case 'reset':
      generation++; abort.abort(); abort = new AbortController();
      for (const r of readers.values()) r.reader.close();
      readers = new Map(); book = new VisionBook();
      post({ t: 'days', generation, days: [] });
      return;
    case 'want':
      for (const inst of m.insts) void readMarket(inst, m.from, m.to, generation).catch(() => report(true));
      return;
    case 'footprint': {
      try {
        const a = m.args, result = book.footprint(a.ids, a.from, a.to, a.tfMs, a.rowStep, a.cuts, a.budget ?? Infinity, a.venues, a.sums);
        post({ t: 'answer', q: m.q, result });
      } catch (error) { post({ t: 'error', q: m.q, message: String(error) }); }
      return;
    }
    case 'minutes': {
      try {
        const result = book.minutes(m.ids, m.from, m.to);
        post({ t: 'answer', q: m.q, result }, result.instruments.flatMap(s => [s.buy.buffer, s.sell.buffer, s.px.buffer, s.lo.buffer, s.hi.buffer]));
      } catch (error) { post({ t: 'error', q: m.q, message: String(error) }); }
      return;
    }
  }
};
