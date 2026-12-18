/**
 * Ryuu Capital (2026-12-18, owner: "New feature we need"): GEX levels on the chart. The call walls, put walls and gamma flip of BTC's
 * options on Deribit (gex/data.ts) as lines across the chart, a line under them saying the net gamma and which side of the flip the price
 * is, and a sheet with the choices, every expiry's open interest and the US options calendar (gex/calendar.ts). Deribit's public book
 * summary is read every five minutes while the levels show and the page is in sight. Office switch `gex`.
 */
import { t } from '../i18n.ts';
import { el } from '../dom.ts';
import { openSheet } from '../sheet.ts';
import { paletteOf } from '../theme.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { amount } from '../units.ts';
import { switchedOff } from '../guide/announce.ts';
import type { Store } from '../store.ts';
import type { RiskChart } from '../guide/risk-calc.ts';
import { DERIBIT_SUMMARY, parseSummary, inScope, scopeEnd, gexLevels, expiryStats, type OptionRow, type GexLevels, type GexScope, type ExpiryKind } from './data.ts';
import { usOptionsCalendar, type CalKind } from './calendar.ts';
import { gexSettings, setGex, onGex } from './settings.ts';

const READ_EVERY = 5 * 60_000;
const CALL = '#6c7cff', PUT = '#e040fb', FLIP = '#f5a623';

let rows: OptionRow[] = [], readAt = 0, triedAt = 0, reading = false, failed = false;
const changed = new Set<() => void>();
async function readOptions(): Promise<void> {
  if (reading) return; reading = true; triedAt = Date.now();
  try {
    const r = await fetch(DERIBIT_SUMMARY);
    const got = r.ok ? parseSummary(await r.json()) : [];
    failed = !got.length; if (got.length) { rows = got; readAt = Date.now(); }
  } catch { failed = true; } finally { reading = false; for (const l of changed) l(); }
}

/** Read Deribit again where the last read is older than five minutes (a failed one waits a minute): for the lines and the Radar alike. */
export function wantOptions(): void {
  const now = Date.now();
  if (document.visibilityState === 'visible' && now - readAt > READ_EVERY && now - triedAt > 60_000) void readOptions();
}
let held: { key: string; levels: GexLevels | null } = { key: '', levels: null };
/** The GEX levels of the expiries chosen, at the last read (guide/radar.ts reads them too); null before a read or with none in scope. */
export function gexNow(): GexLevels | null {
  const s = gexSettings(), key = `${readAt}|${JSON.stringify(s.scope)}`;
  if (held.key !== key) { const now = Date.now(), picked = inScope(rows, s.scope, now); held = { key, levels: picked.length ? gexLevels(picked, now) : null }; }
  return held.levels;
}
export const onOptions = (l: () => void): (() => boolean) => { changed.add(l); return () => changed.delete(l); };

const fmtPx = (x: number): string => Math.round(x).toLocaleString('en-US');
const day = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const shortDay = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const hm = (ms: number): string => new Date(ms).toISOString().slice(11, 16);
function left(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return d ? t('{d}d {h}h', { d: String(d), h: String(h) }) : t('{h}h {m}m', { h: String(h), m: String(m % 60) });
}
const kindWord = (k: ExpiryKind): string => ({ daily: t('Daily expiry'), weekly: t('Weekly expiry'), monthly: t('Monthly expiry'), quarterly: t('Quarterly expiry') })[k];
const calWord = (k: CalKind): string => ({ triple: t('Triple witching (quarterly expiry)'), monthly: t('Monthly options expiry'), vix: t('VIX options and futures'), cme: t('CME Bitcoin futures and options') })[k];
function scopeName(s: GexScope): string {
  switch (s.kind) {
    case 'all': return t('All expiries');
    case 'd30': return t('Next 30 days');
    case 'd7': return t('Next 7 days');
    case 'next': return t('Next expiry');
    case 'only': return t('Only {date}', { date: shortDay(s.expiry) });
    case 'upTo': return t('Up to {date}', { date: shortDay(s.expiry) });
  }
}

export interface GexLayer { on(): boolean; set(on: boolean): void; open(): void }

export function mountGex(store: Store, chart: RiskChart): GexLayer {
  const root = el('div', { class: 'gex-layer' }), canvas = el('canvas', { class: 'gex-lines' });
  // The box (owner, 2026-12-18: "i cannot drag the GEX details around or unselect it"): dragged by its body anywhere on the chart and kept
  // there, a tap opens the sheet, its × turns the levels off.
  const chipText = el('span', { class: 'gex-chip-t' }), chipX = el('button', { type: 'button', class: 'gex-chip-x', ariaLabel: t('Turn GEX levels off'), tip: t('Turn GEX levels off'), textContent: '×' });
  const chip = el('div', { class: 'gex-chip', role: 'button', tabIndex: 0, tip: t('GEX levels: the choices, every expiry and the US options calendar. Drag to move.') }, chipText, chipX);
  root.append(canvas, chip); document.body.append(root);
  chipX.onclick = e => { e.stopPropagation(); setGex({ on: false }); };
  chip.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
  chip.onpointerdown = e => {
    if (e.button !== 0 || e.target === chipX) return;
    const sx = e.clientX, sy = e.clientY, r0 = chip.getBoundingClientRect(), box = root.getBoundingClientRect();
    let moved = false;
    chip.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent): void => {
      if (!moved && Math.hypot(m.clientX - sx, m.clientY - sy) < 4) return;
      moved = true; chip.classList.add('dragging');
      const x = Math.min(Math.max(0, r0.left - box.left + m.clientX - sx), Math.max(0, box.width - r0.width));
      const y = Math.min(Math.max(0, r0.top - box.top + m.clientY - sy), Math.max(0, box.height - r0.height));
      chip.style.left = `${x}px`; chip.style.top = `${y}px`;
    };
    const up = (u: PointerEvent): void => {
      if (u.type === 'pointerup') move(u);
      chip.removeEventListener('pointermove', move); chip.removeEventListener('pointerup', up); chip.removeEventListener('pointercancel', up);
      chip.classList.remove('dragging');
      if (!moved) { open(); return; }
      const r = chip.getBoundingClientRect(), b = root.getBoundingClientRect();
      setGex({ chip: { x: b.width ? (r.left - b.left) / b.width : 0, y: b.height ? (r.top - b.top) / b.height : 0 } });
    };
    chip.addEventListener('pointermove', move); chip.addEventListener('pointerup', up); chip.addEventListener('pointercancel', up);
  };

  let raf = 0, timer = 0, levels: GexLevels | null = null, lastKey = '';
  const live = (): boolean => gexSettings().on && !switchedOff('gex') && chart.coin() === 'BTC';
  const work = (): void => { levels = gexNow(); lastKey = ''; };
  changed.add(() => { work(); kick(); });
  onGex(() => { work(); kick(); schedule(); });

  function schedule(): void {
    clearInterval(timer); timer = 0;
    if (!live()) return;
    wantOptions();
    timer = window.setInterval(() => { if (live()) wantOptions(); }, 30_000);
  }
  const kick = (): void => { if (!raf) raf = requestAnimationFrame(frame); };

  function frame(): void {
    raf = 0;
    if (!live()) { root.hidden = true; return; }
    root.hidden = false;
    const b = chart.plotBox(), s = gexSettings(), p = paletteOf(store.state.theme);
    root.style.left = `${b.left}px`; root.style.top = `${b.top}px`; root.style.width = `${b.width}px`; root.style.height = `${b.height}px`;
    const key = `${b.left}|${b.top}|${b.width}|${b.height}|${Math.round(chart.yOfPrice(levels?.spot || 1))}|${Math.round(chart.yOfPrice((levels?.spot || 1) * 1.01))}|${store.state.theme}|${s.walls}|${s.flip}|${readAt}`;
    if (key !== lastKey) { lastKey = key; paint(b, p); }
    // The box where it was dragged to, kept inside the chart as it resizes.
    const at = s.chip;
    if (at && !chip.classList.contains('dragging')) {
      chip.style.left = `${Math.min(at.x * b.width, Math.max(0, b.width - chip.offsetWidth))}px`; chip.style.top = `${Math.min(at.y * b.height, Math.max(0, b.height - chip.offsetHeight))}px`;
    } else if (!at) { chip.style.left = ''; chip.style.top = ''; }
    const end = scopeEnd(rows, s.scope, Date.now());
    const text = !rows.length ? (failed ? t('GEX · Deribit cannot be reached') : t('GEX · reading Deribit…'))
      : !levels ? t('GEX · no options in {scope}', { scope: scopeName(s.scope) })
      : `${t('GEX {usd} per 1%', { usd: `${levels.net < 0 ? '−' : '+'}${amount(Math.abs(levels.net))}` })} · ${levels.flip === null ? t('no flip near') : levels.spot < levels.flip ? t('below the flip') : t('above the flip')}${end ? ` · ${t('up to {date}', { date: shortDay(end) })}` : ''}`;
    if (chipText.textContent !== text) chipText.textContent = text;
    raf = requestAnimationFrame(frame);
  }

  function paint(b: { width: number; height: number; top: number }, p: ReturnType<typeof paletteOf>): void {
    const dpr = pixelRatio(), W = Math.round(b.width), H = Math.round(b.height);
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.width = `${W}px`; canvas.style.height = `${H}px`; }
    const c = canvas.getContext('2d')!; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    if (!levels) return;
    const s = gexSettings(), lines: { price: number; text: string; color: string; dash: number[] }[] = [];
    if (s.walls) {
      levels.callWalls.forEach((w, i) => lines.push({ price: w.strike, text: `${i ? t('Call wall 2') : t('Call wall')} ${fmtPx(w.strike)}`, color: CALL, dash: i ? [2, 4] : [6, 4] }));
      levels.putWalls.forEach((w, i) => lines.push({ price: w.strike, text: `${i ? t('Put wall 2') : t('Put wall')} ${fmtPx(w.strike)}`, color: PUT, dash: i ? [2, 4] : [6, 4] }));
    }
    if (s.flip && levels.flip !== null) lines.push({ price: levels.flip, text: `${t('Gamma flip')} ${fmtPx(levels.flip)}`, color: FLIP, dash: [8, 3] });
    c.font = '600 10.5px ui-sans-serif, system-ui, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'right';
    const used: number[] = [];
    for (const l of lines) {
      const y = chart.yOfPrice(l.price) - b.top;
      if (y < 0 || y > H) continue;
      c.strokeStyle = l.color; c.lineWidth = 1.25; c.setLineDash(l.dash); c.beginPath(); c.moveTo(0, Math.round(y) + 0.5); c.lineTo(W, Math.round(y) + 0.5); c.stroke(); c.setLineDash([]);
      // Two labels never on top of each other: the later one a line lower.
      let ly = y - 8; while (used.some(u => Math.abs(u - ly) < 13)) ly += 13;
      used.push(ly);
      const tw = c.measureText(l.text).width;
      c.fillStyle = p.panel; c.globalAlpha = 0.85; c.fillRect(W - tw - 14, ly - 7, tw + 10, 14); c.globalAlpha = 1;
      c.fillStyle = l.color; c.fillText(l.text, W - 9, ly);
    }
  }

  function open(): void {
    openSheet(t('GEX levels'), body => {
      body.classList.add('gex-sheet');
      const tabs = el('div', { class: 'seg gex-tabs', role: 'group' }), pane = el('div', { class: 'gex-pane' });
      const names = [t('Settings'), t('Expiries'), t('Calendar')] as const;
      const buttons = names.map((n, i) => el('button', { type: 'button', textContent: n, onclick: () => show(i) }));
      tabs.append(...buttons); body.append(tabs, pane);
      const sw = (label: string, about: string, on: boolean, set: (v: boolean) => void): HTMLElement => {
        const box = el('input', { type: 'checkbox', checked: on }); box.onchange = () => set(box.checked);
        return el('label', { class: 'gex-row' }, el('span', {}, el('b', { textContent: label }), el('small', { textContent: about })), box);
      };
      function show(i: number): void {
        buttons.forEach((b, j) => b.classList.toggle('on', i === j));
        const s = gexSettings(), now = Date.now(), stats = expiryStats(rows, now);
        if (i === 0) {
          const pick = el('select', { class: 'gex-select', ariaLabel: t('Expiries') });
          const opt = (value: string, text: string): HTMLOptionElement => el('option', { value, textContent: text });
          pick.append(opt('all', t('All expiries')), opt('d30', t('Next 30 days')), opt('d7', t('Next 7 days')), opt('next', t('Next expiry')),
            ...stats.map(e => opt(String(e.expiry), `${day(e.expiry)} · ${Math.round(e.total).toLocaleString('en-US')} BTC`)));
          pick.value = s.scope.kind === 'only' || s.scope.kind === 'upTo' ? String(s.scope.expiry) : s.scope.kind;
          const mode = el('div', { class: 'seg gex-mode', role: 'group' });
          const only = el('button', { type: 'button', textContent: t('This expiry alone') }), upTo = el('button', { type: 'button', textContent: t('Every expiry up to it') });
          mode.append(only, upTo);
          const sync = (): void => { const k = gexSettings().scope.kind; mode.hidden = k !== 'only' && k !== 'upTo'; only.classList.toggle('on', k === 'only'); upTo.classList.toggle('on', k === 'upTo'); };
          pick.onchange = () => {
            const v = pick.value;
            setGex({ scope: v === 'all' || v === 'd30' || v === 'd7' || v === 'next' ? { kind: v } : { kind: gexSettings().scope.kind === 'upTo' ? 'upTo' : 'only', expiry: Number(v) } }); sync();
          };
          only.onclick = () => { const sc = gexSettings().scope; if (sc.kind === 'only' || sc.kind === 'upTo') setGex({ scope: { kind: 'only', expiry: sc.expiry } }); sync(); };
          upTo.onclick = () => { const sc = gexSettings().scope; if (sc.kind === 'only' || sc.kind === 'upTo') setGex({ scope: { kind: 'upTo', expiry: sc.expiry } }); sync(); };
          sync();
          pane.replaceChildren(
            sw(t('Show GEX levels'), t('Gamma exposure of BTC options on Deribit: where dealers\' hedging may buy or sell as the price moves.'), s.on, v => setGex({ on: v })),
            el('div', { class: 'gex-row col' }, el('span', {}, el('b', { textContent: t('Expiries') }), el('small', { textContent: t('Which options count: the next expiry shows what matters today, all of them the larger picture, or pick one date.') })), pick, mode),
            sw(t('Call and put walls'), t('The strikes whose calls (call walls) and puts (put walls) hold the most gamma: prices where moves often slow.'), s.walls, v => setGex({ walls: v })),
            sw(t('Gamma flip'), t('Where the options\' net gamma changes sign: above it dealers\' hedging tends to damp moves, below it to add to them.'), s.flip, v => setGex({ flip: v })),
            el('p', { class: 'gex-note', textContent: `${t('Deribit public data, read every 5 minutes.')}${readAt ? ` ${t('Last read {time} UTC.', { time: hm(readAt) })}` : ''} ${t('Estimates from open interest, not dealers\' real positions. Not financial advice.')}` }),
          );
        } else if (i === 1) {
          const tb = el('table', { class: 'gex-table' });
          tb.append(el('tr', {}, ...[t('Expiry'), t('Calls'), t('Puts'), t('Total'), t('Value'), t('Share'), t('Gamma')].map(h => el('th', { textContent: h }))));
          const big = stats.length ? Math.max(...stats.map(e => e.total)) : 1;
          for (const e of stats) {
            const tr = el('tr', { className: e.share >= 0.2 ? 'big' : '' });
            const total = el('td', { className: 'gex-total', textContent: Math.round(e.total).toLocaleString('en-US') }); total.style.setProperty('--w', `${Math.round(e.total / big * 100)}%`);
            tr.append(el('td', {}, el('b', { textContent: day(e.expiry) }), el('small', { textContent: `${kindWord(e.kind)} · 08:00 UTC · ${left(e.expiry - now)}` })),
              el('td', { textContent: Math.round(e.calls).toLocaleString('en-US') }), el('td', { textContent: Math.round(e.puts).toLocaleString('en-US') }), total,
              el('td', { textContent: amount(e.usd) }), el('td', { textContent: e.share < 0.01 ? '<1%' : `${Math.round(e.share * 100)}%` }), el('td', { textContent: e.gammaShare < 0.01 ? '<1%' : `${Math.round(e.gammaShare * 100)}%` }));
            tb.append(tr);
          }
          if (stats.length) {
            const sum = (f: (e: typeof stats[number]) => number): number => stats.reduce((a, e) => a + f(e), 0);
            const n = (x: number): string => Math.round(x).toLocaleString('en-US');
            tb.append(el('tr', { className: 'gex-sum' }, el('td', {}, el('b', { textContent: t('All expiries') }), el('small', { textContent: t('{n} expiries', { n: String(stats.length) }) })),
              el('td', { textContent: n(sum(e => e.calls)) }), el('td', { textContent: n(sum(e => e.puts)) }), el('td', { textContent: n(sum(e => e.total)) }),
              el('td', { textContent: amount(sum(e => e.usd)) }), el('td', { textContent: '100%' }), el('td', { textContent: '100%' })));
          }
          pane.replaceChildren(el('h4', { textContent: t('BTC options on Deribit, by expiry') }), stats.length ? tb : el('p', { textContent: t('Reading Deribit…') }),
            el('p', { class: 'gex-note', textContent: t('Open interest in BTC; value at the index price. Gamma: the expiry\'s share of the options\' gamma at the price now.') }));
        } else {
          const tb = el('table', { class: 'gex-table' });
          tb.append(el('tr', {}, ...[t('Date'), t('What ends'), t('Ends, UTC'), t('Time left')].map(h => el('th', { textContent: h }))));
          for (const e of usOptionsCalendar(now, 6)) {
            tb.append(el('tr', { className: e.kind === 'triple' ? 'big' : '' }, el('td', { textContent: day(e.at) }),
              el('td', {}, el('span', { textContent: calWord(e.kind) }), ...(e.early ? [el('small', { textContent: t('A day early: a market holiday') })] : [])),
              el('td', { textContent: hm(e.at) }), el('td', { textContent: left(e.at - now) })));
          }
          pane.replaceChildren(el('h4', { textContent: t('US options calendar') }), tb,
            el('p', { class: 'gex-note', textContent: t('Equity options end on the third Friday at the New York close (March, June, September and December: triple witching); VIX the Wednesday 30 days before the next month\'s; CME Bitcoin on the month\'s last Friday at 16:00 London. Worked out from the exchanges\' rules and holidays.') }));
        }
      }
      show(0);
      const again = onOptions(() => { if (body.isConnected) show(Math.max(0, buttons.findIndex(b => b.classList.contains('on')))); else again(); });
      wantOptions();
    });
  }

  schedule(); kick();
  addEventListener('resize', kick);
  return { on: () => gexSettings().on, set: on => setGex({ on }), open };
}
