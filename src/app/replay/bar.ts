import { el, setHidden } from '../dom.ts';
import { t, tn } from '../i18n.ts';
import { clock, price as fmtPrice } from '../format.ts';
import { helpButton } from '../help.ts';
import { switchedOff } from '../guide/announce.ts';
import { formatDateTime, parseDateTime } from '../price-line.ts';
import type { Store } from '../store.ts';
import { REPLAY_SPEEDS, caughtUp, delayed, pageNow, pauseReplay, playReplay, replayView, replaying, seekReplay, seekTo, setReplaySpeed, startReplay, stepReplay, stopReplay, type ReplaySpeed } from './clock.ts';
import { availChips, gapLines } from './avail.ts';
import { PRACTICE_FEE, emptyBook, flatten, rewind, summary, trade, type PracticeBook, type PracticeSide } from './practice.ts';

/** The moment shown, to the second (seconds are the same on every clock). */
const withSeconds = (t: number): string => `${clock(t, true)}:${String(new Date(t).getUTCSeconds()).padStart(2, '0')}`;
/** Signed dollars to the cent, for the practice sheet. */
export const money = (v: number): string => `${v < 0 ? '−' : v > 0 ? '+' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Ryuu (2026-12-20): the replay's step buttons, jump, practice and keys; the Office can switch them off (`flag_replaypro`), leaving the old bar. */
export const replayPro = (): boolean => !switchedOff('replaypro');
/** A replay the person started (the free chart's delay alone is not one), with the practice tools on: drawings can be changed in it. */
export const practiceReplay = (): boolean => replayPro() && ownReplay();
const ownReplay = (): boolean => replaying() && !(delayed() && (replayView()?.from ?? 0) < 0);

export interface ReplayHost {
  redraw(): void;
  placeAt(t: number): void;
  live(): void;
  /** The chart's candle length, for a step. */
  tf(): number;
  /** The earliest moment anything is held (a step back or a jump stops there); null when unknown. */
  floor(): number | null;
  /** The price the replay shows now (the close of its candle under way), 0 without one. */
  price(): number;
  /** The coin traded, for the practice sheet's sizes. */
  coin(): string;
  /** Binance's daily trade files for the footprint and CVD before the source's recording (replay/files.ts). */
  files?: ReplayFilesHost;
  /** What the page holds at a moment, for the line of what the replay can show there. */
  avail?: ReplayAvailHost;
}
/** The heatmap at a moment (Hub.depthAt), and where the page's own recording of the flow and footprint begins. */
export interface ReplayAvailHost {
  depthAt(t: number): 'yes' | 'before' | 'gap' | null;
  flowSince(): number;
}
/** Shown once: the explainer of what a replay shows opens the first time one starts (and from its ⓘ button after). */
const INTRO_KEY = 'ryuu.replay.intro';
/** What the bar asks of the replay's files. */
export interface ReplayFilesHost {
  start(from: number): void; seek(at: number): void; stop(): void; tick(now: number, speed: number): void;
  note(now: number): { text: string; tip: string; state: string } | null;
  flowAt(now: number): 'recorded' | 'files' | 'some' | 'reading' | 'none' | null;
}

/**
 * The replay's controls, on the map above its time axis: a REPLAY badge, a step back, play or pause, a step forward (one candle, paused), the
 * speed, the moment shown (a click types another to jump to), practice trades and Live (back to now). While it runs the map is drawn about
 * four times a second (the panes under it follow the map's frames); it never touches the store per tick.
 */
export class ReplayBar {
  readonly root = el('div', { class: 'replay-bar', hidden: true });
  #main = el('div', { class: 'replay-row' });
  #badge = el('strong', { class: 'replay-badge', textContent: t('Replay') });
  #back = el('button', { type: 'button', class: 'replay-step back', ariaLabel: t('Back one candle'), tip: t('Back one candle (←)') });
  #play = el('button', { type: 'button', class: 'replay-play', ariaLabel: t('Pause') });
  #fwd = el('button', { type: 'button', class: 'replay-step fwd', ariaLabel: t('Forward one candle'), tip: t('Forward one candle (→)') });
  #speed = el('select', { ariaLabel: t('Speed') });
  #time = el('button', { type: 'button', class: 'replay-time', tip: t('Jump to another moment') });
  #jump = el('input', { type: 'datetime-local', class: 'replay-jump', ariaLabel: t('Date and time'), hidden: true });
  #practiceBtn = el('button', { type: 'button', class: 'replay-practice-btn', textContent: t('Practice'), tip: t('Practice trades: buy and sell at the replay\'s price; nothing is sent') });
  #practice = el('div', { class: 'replay-row replay-practice', hidden: true });
  #size = el('input', { type: 'number', class: 'replay-size', min: '10', step: '100', value: '1000', ariaLabel: t('Order size in dollars') });
  #fee = el('input', { type: 'number', class: 'replay-fee', min: '0', max: '1', step: '0.01', value: String(PRACTICE_FEE * 100), ariaLabel: t('Fee per fill, %') });
  #sheet = el('span', { class: 'replay-sheet' });
  /** Ryuu (2026-12-20): where the footprint and CVD of an older moment come from, or why there are none (replay/files.ts). */
  #note = el('div', { class: 'replay-note', hidden: true, role: 'status' });
  /** What the chart shows at the replay's moment (`availChips`). */
  #avail = el('div', { class: 'replay-avail', role: 'status' });
  #availKey = '';
  /** On the map, where part of it is blank at the replay's moment (main.ts puts it on the map). */
  readonly gap = el('div', { class: 'replay-gap', hidden: true, role: 'status' });
  #intro: HTMLDialogElement | null = null;
  #noteTimer = 0;
  #frame = 0;
  #lastDraw = 0;
  #hideTimer = 0;
  #book: PracticeBook = emptyBook();
  /** Practice trades on the map: read by the map's painter (main.ts), only while the practice row is open. */
  get book(): PracticeBook | null { return this.#practice.hidden || !this.#own() ? null : this.#book; }

  constructor(private store: Store, private host: ReplayHost) {
    for (const s of REPLAY_SPEEDS) this.#speed.append(new Option(`${s}×`, String(s)));
    this.#speed.onchange = () => { setReplaySpeed(Number(this.#speed.value) as ReplaySpeed); this.#sync(); };
    this.#play.onclick = () => this.toggle();
    this.#back.onclick = () => this.step(-1);
    this.#fwd.onclick = () => this.step(1);
    this.#time.onclick = () => this.#openJump();
    this.#jump.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.#doJump(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.#closeJump(); } });
    this.#jump.addEventListener('blur', () => window.setTimeout(() => { if (!this.#jump.hidden) this.#doJump(); }, 0));
    this.#practiceBtn.onclick = () => {
      const open = this.#practice.hidden;
      this.#practice.hidden = !open; this.#practiceBtn.classList.toggle('on', open); this.#practiceBtn.setAttribute('aria-pressed', String(open));
      this.#renderSheet(); this.host.redraw();
    };
    const live = el('button', { type: 'button', class: 'replay-live', textContent: t('Live'), tip: t('Leave the replay and go back to now') });
    live.onclick = () => this.stop();
    const info = el('button', { type: 'button', class: 'replay-info', textContent: 'ⓘ', ariaLabel: t('What replay shows'), tip: t('What replay shows, and how far back') });
    info.onclick = () => this.explain();
    this.#main.append(this.#badge, this.#back, this.#play, this.#fwd, this.#speed, this.#time, this.#jump, this.#practiceBtn, live, info, helpButton('replay'));
    const buy = el('button', { type: 'button', class: 'replay-buy', textContent: t('Buy'), tip: t('Buy at the replay\'s price') });
    const sell = el('button', { type: 'button', class: 'replay-sell', textContent: t('Sell'), tip: t('Sell at the replay\'s price') });
    const flat = el('button', { type: 'button', class: 'replay-flat', textContent: t('Flatten'), tip: t('Close the whole position at the replay\'s price') });
    const reset = el('button', { type: 'button', class: 'replay-reset', textContent: t('Reset'), tip: t('Clear the practice trades') });
    buy.onclick = () => this.#order(1); sell.onclick = () => this.#order(-1);
    flat.onclick = () => { const p = this.host.price(); if (p > 0) { this.#book = flatten(this.#book, p, pageNow(), this.#feeRate()); this.#changed(); } };
    reset.onclick = () => { this.#book = emptyBook(); this.#changed(); };
    // The controls in a group of their own: one line that slides sideways on a phone, the sheet under it (styles.css).
    this.#practice.append(
      el('span', { class: 'replay-controls' },
        el('label', { class: 'replay-field' }, el('span', { textContent: '$' }), this.#size),
        buy, sell, flat,
        el('label', { class: 'replay-field', tip: t('Fee per fill, %') }, el('span', { textContent: t('Fee %') }), this.#fee),
        reset),
      this.#sheet,
    );
    this.root.append(this.#main, this.#avail, this.#note, this.#practice);
    // A hidden tab draws nothing: the replay waits for it, rather than jumping on by the time it was away.
    document.addEventListener('visibilitychange', () => {
      if (!replaying()) return;
      if (document.hidden) { if (replayView()?.playing) { pauseReplay(); this.#autoPaused = true; this.#sync(); } }
      else if (this.#autoPaused) { this.#autoPaused = false; playReplay(); this.#sync(); }
    });
    // The replay's keys, while one plays (its own, not the shortcut table's, so they do nothing live): Space plays or pauses, the arrows step.
    window.addEventListener('keydown', e => {
      if (!this.#own() || !replayPro() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLSelectElement || a instanceof HTMLTextAreaElement || (a instanceof HTMLElement && a.isContentEditable)) return;
      if (document.querySelector('dialog[open], .menu') !== null) return;
      if (e.key === ' ' && !(a instanceof HTMLButtonElement)) { e.preventDefault(); this.toggle(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); this.step(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); this.step(-1); }
    });
  }
  #autoPaused = false;
  /**
   * The earliest moment anything was held at any time in this replay. What the chart holds changes with the timeframe (500 candles of 1m reach
   * back hours, of 1h weeks), and a replay started further back is not to be moved on by it (review 2026-12-21).
   */
  #low = Infinity;
  #floor(): number { this.#low = Math.min(this.#low, this.host.floor() ?? Infinity); return this.#low === Infinity ? -Infinity : this.#low; }

  /** A replay of the person's own runs (the free chart's delay alone is not one to control). */
  #own(): boolean { return ownReplay(); }

  /** Replay from `from` (already within what is held): the map's live edge becomes that moment and moves on at the chosen speed. */
  start(from: number, speed: ReplaySpeed = 10): void {
    window.clearTimeout(this.#hideTimer);
    // A new replay is a new practice sheet; from inside a replay, the sheet goes back to the new start (later trades taken back).
    this.#book = this.#own() ? rewind(this.#book, from) : emptyBook();
    startReplay(from, speed);
    this.#low = Math.min(from, this.host.floor() ?? Infinity);
    this.host.files?.start(from);
    window.clearInterval(this.#noteTimer); this.#noteTimer = window.setInterval(() => this.#filesTick(), 500);
    this.host.placeAt(from);
    this.root.hidden = false; this.root.classList.remove('ended');
    this.#applyPro();
    this.#sync();
    this.#availKey = ''; this.#filesTick();
    // The first replay opens the explainer (paused while it is open).
    let seen = true;
    try { seen = localStorage.getItem(INTRO_KEY) === '1'; } catch { /* storage off: not shown by itself */ }
    if (!seen && this.#own()) this.explain();
  }

  /** The explainer of what a replay shows and how far back (the ⓘ button; by itself the first time). A playing replay pauses while it is open. */
  explain(): void {
    try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* nothing to remember it in */ }
    if (this.#intro?.open) return;
    const wasPlaying = !!replayView()?.playing;
    if (wasPlaying) { pauseReplay(); this.#sync(); }
    const row = (head: string, text: string): HTMLElement => el('li', {}, el('strong', { textContent: head }), el('span', { textContent: ` ${text}` }));
    const done = el('button', { type: 'button', class: 'replay-intro-ok', textContent: t('Got it') });
    const dialog = this.#intro = el('dialog', { class: 'replay-intro', ariaLabel: t('What replay shows') },
      el('h3', { textContent: t('What replay shows') }),
      el('ul', {},
        row(t('Candles:'), t('as far back as the exchange\'s history.')),
        row(t('Footprint, CVD and delta:'), switchedOff('replayfiles') ? t('every venue for the hours we recorded (up to the last 48 hours); none before that.') : t('every venue for the hours we recorded (up to the last 48 hours). For any older date, Binance coins only, from Binance\'s free daily trade files; a day\'s file comes out the next morning (UTC). Other venues have only the hours we recorded.')),
        row(t('Heatmap:'), t('only where our recorder ran. Before that, or in a gap, the map is blank and says so.')),
        row(t('Order book ladder (DOM):'), t('cannot be replayed, nor can the profile column and the dot rows above the flow column.')),
        row(t('Tape:'), t('does not follow the replay. It always shows live orders.')),
        // Practice is one of the replay tools the Office switch `flag_replaypro` hides: not named where its button is not shown (Tester, 2026-12-20).
        ...(replayPro() ? [row(t('Practice trades:'), t('pretend. A 0.05% fee per fill to start; nothing is sent to an exchange and nothing is saved.'))] : []),
        row(t('Sounds and alerts:'), t('off during a replay.'))),
      el('p', { class: 'replay-intro-foot', textContent: t('The line under the controls shows what is available at the moment being replayed. Not financial advice.') }),
      done);
    done.onclick = () => dialog.close();
    dialog.addEventListener('close', () => { dialog.remove(); if (this.#intro === dialog) this.#intro = null; if (wasPlaying && replaying() && !replayView()?.playing) { playReplay(); this.#sync(); } });
    document.body.append(dialog);
    dialog.showModal();
    done.focus();
  }

  /** Back to live; with a `note`, the bar says it for a few seconds before it goes. */
  stop(note = ''): void {
    // The free chart's delay alone (no replay of its own running) is not a replay to leave.
    if (!this.#own()) return;
    stopReplay();
    this.host.files?.stop();
    window.clearInterval(this.#noteTimer); this.#noteTimer = 0; this.#note.hidden = true; this.gap.hidden = true;
    cancelAnimationFrame(this.#frame); this.#frame = 0;
    this.#closeJump();
    // On the free chart a replay ends back on the delayed edge, never live.
    this.store.set({ replay: replayView() });
    document.documentElement.classList.remove('is-replay');
    this.host.live();
    if (!note) { this.root.hidden = true; return; }
    this.root.classList.add('ended'); this.#time.textContent = note;
    this.#hideTimer = window.setTimeout(() => { this.root.hidden = true; this.root.classList.remove('ended'); }, 4_000);
  }

  /** Play or pause. */
  toggle(): void { if (!this.#own()) return; if (replayView()?.playing) pauseReplay(); else playReplay(); this.#sync(); }

  /** One candle on or back, paused there (bar by bar). Going back takes back the practice fills after the new moment. */
  step(dir: 1 | -1): void {
    if (!this.#own()) return;
    const to = stepReplay(this.host.tf(), dir, this.#floor());
    if (to === null) return;
    if (dir < 0) this.#book = rewind(this.#book, to);
    this.#sync(); this.host.redraw();
  }

  /** Jump to `at` (never before what is held nor after now), paused or playing as it was. */
  seek(at: number): void {
    if (!this.#own()) return;
    seekReplay(seekTo(at, pageNow(), this.#floor()));
    this.host.files?.seek(pageNow());
    this.#book = rewind(this.#book, pageNow());
    this.host.placeAt(pageNow());
    this.#sync();
  }

  #openJump(): void {
    if (!replayPro() || !this.#own()) return;
    this.#jump.value = formatDateTime(pageNow(), this.store.state.timeZone);
    this.#time.hidden = true; this.#jump.hidden = false;
    requestAnimationFrame(() => this.#jump.focus());
  }
  #closeJump(): void { this.#jump.hidden = true; this.#time.hidden = false; }
  #doJump(): void {
    if (this.#jump.hidden) return;
    const at = parseDateTime(this.#jump.value, this.store.state.timeZone);
    this.#closeJump();
    if (at !== null && Math.abs(at - pageNow()) >= 1_000) this.seek(at);
  }

  #feeRate(): number { const v = Number(this.#fee.value); return this.#fee.value !== '' && Number.isFinite(v) && v >= 0 ? Math.min(v, 1) / 100 : PRACTICE_FEE; }
  #order(side: PracticeSide): void {
    const p = this.host.price(), usd = Number(this.#size.value);
    if (!(p > 0)) { this.#say(t('No price at this moment yet.')); return; }
    if (!(usd > 0)) { this.#say(t('Type an order size in dollars.')); return; }
    this.#book = trade(this.#book, side, usd, p, pageNow(), this.#feeRate());
    this.#changed();
  }
  #changed(): void { this.#sayUntil = 0; this.#renderSheet(); this.host.redraw(); }
  /** A word in place of the sheet, kept for four seconds (the sheet redraws many times a second while playing). */
  #sayUntil = 0;
  #say(text: string): void { this.#sayUntil = Date.now() + 4_000; this.#sheet.textContent = text; this.#sheet.classList.remove('up', 'down'); }

  /** The practice sheet: the position, its entry and open result, and the closed round trips after fees. */
  #renderSheet(): void {
    if (this.#practice.hidden || Date.now() < this.#sayUntil) return;
    const s = summary(this.#book, this.host.price()), coin = this.host.coin();
    const qty = s.qty.toPrecision(4).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''), at = fmtPrice(s.entry);
    const pos = s.side === 'flat' ? t('No position') : s.side === 'long' ? t('Long {qty} {coin} at {price}', { qty, coin, price: at }) : t('Short {qty} {coin} at {price}', { qty, coin, price: at });
    const open = s.side === 'flat' ? '' : ` · ${t('open {pnl}', { pnl: money(s.open) })}`;
    const won = s.winRate === null ? '' : ` · ${tn(s.trades, '{n} trade, {pct}% won', '{n} trades, {pct}% won', { pct: String(Math.round(s.winRate * 100)) })}`;
    const text = `${pos}${open} · ${t('net {pnl}', { pnl: money(s.net) })} (${t('fees {fees}', { fees: money(-s.fees) })})${won}`;
    if (this.#sheet.textContent !== text) this.#sheet.textContent = text;
    this.#sheet.classList.toggle('up', s.net > 0); this.#sheet.classList.toggle('down', s.net < 0);
  }

  /** The files read on ahead of the moment shown, and the line saying where the footprint and CVD come from (twice a second, paused too: a file reads on). */
  #filesTick(): void {
    const files = this.host.files;
    if (!this.#own()) { this.#note.hidden = true; this.gap.hidden = true; return; }
    const now = pageNow();
    files?.tick(now, replayView()?.speed ?? 1);
    // What each part of the chart shows at this moment, and words on the map where a part of it is blank.
    const heat = this.host.avail?.depthAt(now) ?? null;
    const since = this.host.avail?.flowSince() ?? 0;
    const flow = files?.flowAt(now) ?? (since > 0 ? (now >= since ? 'recorded' : 'none') : null);
    const chips = availChips(heat, flow), key = chips.map(c => `${c.state}|${c.text}`).join('·');
    if (key !== this.#availKey) {
      this.#availKey = key;
      this.#avail.replaceChildren(...chips.map(c => { const chip = el('span', { class: 'replay-chip', textContent: c.text }); chip.dataset.state = c.state; return chip; }));
    }
    const lines = gapLines(heat, flow), gapText = lines.join(' · ');
    setHidden(this.gap, !lines.length);
    if (this.gap.textContent !== gapText) this.gap.textContent = gapText;
    const note = files?.note(now) ?? null;
    // The chips say when all is there; the line under them says only what is being read or why there is none.
    this.#note.hidden = !note || note.state === 'ready';
    if (!note) return;
    if (this.#note.textContent !== note.text) this.#note.textContent = note.text;
    this.#note.dataset.state = note.state; this.#note.dataset.tip = note.tip;
  }

  /** The new controls follow the Office switch, checked each time a replay starts (it can change while the page is open). */
  #applyPro(): void {
    const on = replayPro();
    for (const x of [this.#back, this.#fwd, this.#practiceBtn]) x.hidden = !on;
    if (!on) { this.#practice.hidden = true; this.#closeJump(); }
    this.#time.disabled = !on;
    document.documentElement.classList.toggle('is-replay', on);
  }

  #sync(): void {
    const view = replayView();
    this.store.set({ replay: view });
    if (!view) return;
    this.#play.classList.toggle('paused', !view.playing);
    this.#play.ariaLabel = view.playing ? t('Pause') : t('Play');
    this.#play.dataset.tip = view.playing ? t('Pause (Space)') : t('Play (Space)');
    this.root.classList.toggle('paused', !view.playing);
    if (this.#speed.value !== String(view.speed)) this.#speed.value = String(view.speed);
    this.#time.textContent = withSeconds(pageNow());
    this.#renderSheet();
    if (view.playing && !this.#frame) this.#frame = requestAnimationFrame(this.#tick);
  }

  #tick = (): void => {
    this.#frame = 0;
    if (!replaying()) return;
    if (caughtUp()) { this.stop(delayed() ? t('The replay reached the delayed edge.') : t('The replay caught up with now: live again.')); return; }
    const now = performance.now();
    if (now - this.#lastDraw >= 250 && document.visibilityState === 'visible') {
      this.#lastDraw = now;
      const text = withSeconds(pageNow());
      if (this.#time.textContent !== text) this.#time.textContent = text;
      if (replayView()?.playing) { this.host.redraw(); this.#renderSheet(); }
    }
    // Paused: nothing moves, so no frames; play asks for them again (#sync).
    if (replayView()?.playing) this.#frame = requestAnimationFrame(this.#tick);
  };
}
