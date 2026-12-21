import { el } from '../dom.ts';
import { currentCoin } from '../coin.ts';
import { heatOff } from '../ryuu-extras.ts';
import type { Store } from '../store.ts';
import { makeOrb } from './orb.ts';
import { microNow } from './micro.ts';
import { stressScore } from './log-setup.ts';
import { switchedOff } from './announce.ts';

/**
 * Ryuu Capital (2026-12-06): Astraeus, Ryuu's AI analyst (members). A panel docked at the side of the terminal: the member asks a question,
 * the terminal sends a picture of the chart, a few facts about it (coin, market, timeframe, layers, recent candles) and the conversation
 * to /api/ai (functions/api/ai.js), and the answer streams in. It also answers any question about crypto, markets and trading. It explains
 * and teaches; it never tells anyone to buy or sell. Until the owner launches it (back office), members see "coming soon".
 */

export interface Turn { role: 'user' | 'assistant'; content: string }

const KEY = 'hlm-ryuu-astraeus';
const SUGGEST = ['What am I looking at on this chart?', 'Where are the biggest liquidity walls and liquidation clusters?', 'What would confirm a move up, and what would break it?', 'Explain funding, open interest and liquidations simply.'];

let store: Store | null = null;
let panel: HTMLElement | null = null;
let open = false;
let onToggle: (open: boolean) => void = () => {};
/** Puts a question in the box and asks it (set when the panel is built). */
let askNow: ((q: string) => void) | null = null;

export function watchAsk(listener: (open: boolean) => void): void { onToggle = listener; listener(open); }
export function toggleAsk(s: Store, force?: boolean): void {
  store = s;
  open = force ?? !open;
  if (open) { (panel ??= build()).hidden = false; place(panel); panel.querySelector<HTMLTextAreaElement>('textarea')?.focus(); void import('./alerts-panel.ts').then(m => m.closeAlerts()); } else if (panel) panel.hidden = true;
  onToggle(open);
}

/** Opens Astraeus and asks `q` (the Alerts panel's "Ask Astraeus"). */
export function askAstraeus(s: Store, q: string): void { toggleAsk(s, true); askNow?.(q); }

function place(p: HTMLElement): void {
  const bar = [...document.querySelectorAll<HTMLElement>('#app > .cc-bar, #app > .toolbar')].filter(b => b.offsetHeight > 0).pop();
  p.style.top = `${bar ? Math.round(bar.getBoundingClientRect().bottom) : 0}px`;
}

/** Reads server-sent events out of a text buffer: the complete ones, and what is left over (exported for the tests). */
export function readEvents(buffer: string): { events: { event: string; data: unknown }[]; rest: string } {
  const parts = buffer.split('\n\n'), rest = parts.pop() ?? '', events: { event: string; data: unknown }[] = [];
  for (const part of parts) {
    let event = 'message', data = '';
    for (const line of part.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (!data) continue;
    try { events.push({ event, data: JSON.parse(data) }); } catch { /* a broken event is skipped */ }
  }
  return { events, rest };
}

/** The conversation as sent: the last ten turns, empty ones dropped, starting with a question (exported for the tests). */
export function trimTurns(turns: readonly Turn[]): Turn[] {
  const out = turns.filter(t => t.content.trim()).slice(-10);
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

/** The facts about the chart that go with the picture. */
async function chartFacts(): Promise<Record<string, unknown>> {
  const s = store!.state, coin = currentCoin().coin;
  const market = s.markets.find(m => m.id === s.marketId);
  const layers = Object.entries(s.show).filter(([, on]) => on).map(([k]) => k);
  if (s.liqLevels.on) layers.push(coin === 'BTC' ? 'liquidation levels' : 'liquidation levels (tracked wallets only: a sample, not the whole market)');
  if (!heatOff()) layers.push('heatmap');
  const indicators = [...document.querySelectorAll<HTMLElement>('[id^="ryuu-ind-"]')].map(n => n.id.slice('ryuu-ind-'.length));
  const verdict = [...document.querySelectorAll<HTMLElement>('.liq-verdict')].find(n => n.offsetHeight > 0)?.innerText.trim();
  const facts: Record<string, unknown> = {
    coin, timeframe: s.timeframe,
    market: market ? { venue: market.venue, symbol: market.symbol, type: market.marketType } : s.marketId || 'all venues',
    layersOn: layers, indicatorsOn: indicators, page: location.pathname,
    timeUtc: new Date().toISOString().slice(0, 16).replace('T', ' '),
  };
  if (verdict) facts.liquidationVerdict = verdict.slice(0, 600);
  try {
    const r = await fetch(`https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(coin)}USDT&interval=${encodeURIComponent(s.timeframe)}&limit=60`, { signal: AbortSignal.timeout(5000) });
    if (r.ok) {
      const rows = await r.json() as (string | number)[][];
      facts.referenceCandles = { source: `Binance spot ${coin}USDT, ${s.timeframe}, oldest first`, columns: ['openTimeUtc', 'open', 'high', 'low', 'close', 'volume'],
        rows: rows.map(k => [new Date(Number(k[0])).toISOString().slice(0, 16).replace('T', ' '), +k[1], +k[2], +k[3], +k[4], Math.round(+k[5])]) };
      facts.lastPrice = +rows[rows.length - 1][4];
    }
  } catch { /* the picture still goes */ }
  return facts;
}

/** The chart as a JPEG (base64), at most 1568 pixels on its long side; the panels are hidden while it is taken. */
async function chartPicture(): Promise<string | null> {
  const hide = [...document.querySelectorAll<HTMLElement>('.ask-panel, .nw-panel')].filter(n => !n.hidden);
  hide.forEach(n => { n.hidden = true; });
  try {
    const { capturePageReady } = await import('../screenshot/capture.ts');
    const snap = await capturePageReady();
    const k = Math.min(1, 1568 / Math.max(snap.canvas.width, snap.canvas.height));
    const c = document.createElement('canvas');
    c.width = Math.round(snap.canvas.width * k); c.height = Math.round(snap.canvas.height * k);
    c.getContext('2d')!.drawImage(snap.canvas, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1] ?? null;
  } catch (error) { console.warn('Astraeus: the chart picture failed; sent without it:', error); return null; }
  finally { hide.forEach(n => { n.hidden = false; }); }
}

/** A light rendering of the answer: paragraphs, bullets and **bold**, built from text nodes (no HTML from the network). */
function render(into: HTMLElement, text: string): void {
  into.replaceChildren();
  let ul: HTMLElement | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+/.test(line);
    if (!line.trim()) { ul = null; continue; }
    const node = el(bullet ? 'li' : 'p');
    line.replace(/^\s*[-*•]\s+/, '').replace(/^#+\s*/, '').split(/(\*\*[^*]+\*\*)/).forEach(bit => {
      node.append(bit.startsWith('**') && bit.endsWith('**') && bit.length > 4 ? el('b', { textContent: bit.slice(2, -2) }) : document.createTextNode(bit));
    });
    if (bullet) { if (!ul) into.append(ul = el('ul')); ul.append(node); } else { ul = null; into.append(node); }
  }
}

/**
 * Directive 20 §5.2: a committee answer (### Orderflow Agent … ### Committee) drawn as three agent cards and the committee's summary. While it
 * streams, the agent being written shows as working and the ones after it as waiting.
 */
const isCommittee = (text: string): boolean => /^\s*###\s*Orderflow Agent/.test(text);
function renderCommittee(into: HTMLElement, text: string, streaming: boolean): void {
  const parts = text.split(/^###\s*/m).filter(x => x.trim()).map(x => { const i = x.indexOf('\n'); return { title: (i < 0 ? x : x.slice(0, i)).trim(), body: i < 0 ? '' : x.slice(i + 1) }; });
  into.replaceChildren();
  into.classList.add('ask-committee');
  const names = ['Orderflow Agent', 'Cohorts Agent', 'Structure Agent'], about: Record<string, string> = { 'Orderflow Agent': 'CVD · OFI · VPIN · walls', 'Cohorts Agent': 'Hyperliquid wallet groups', 'Structure Agent': 'TPO · funding · open interest' };
  const grid = el('div', { class: 'cm-agents' });
  names.forEach(name => {
    const part = parts.find(x => x.title.startsWith(name)), lastIdx = parts.length - 1, at = part ? parts.indexOf(part) : -1;
    const state = !part ? (streaming ? 'waiting' : 'done') : streaming && at === lastIdx ? 'working' : 'done';
    const body = el('div', { class: 'cm-body' });
    if (part) render(body, part.body); else body.append(el('p', { class: 'cm-wait', textContent: streaming ? 'Waiting for the desk…' : 'n/a' }));
    grid.append(el('section', { class: `cm-agent ${state}` }, el('header', {}, el('i', { class: 'cm-dot' }), el('b', { textContent: name }), el('small', { textContent: about[name] ?? '' })), body));
  });
  into.append(grid);
  const sum = parts.find(x => x.title.startsWith('Committee'));
  if (sum) { const box = el('section', { class: 'cm-sum' }, el('header', {}, el('b', { textContent: 'Committee synthesis' }))); const b = el('div'); render(b, sum.body); box.append(b); into.append(box); }
}

function build(): HTMLElement {
  const turns: Turn[] = (() => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as Turn[]; } catch { return []; } })();
  let busy = false, controller: AbortController | null = null, gated: 'members' | 'soon' | null = null;

  const close = el('button', { type: 'button', class: 'nw-btn', textContent: '✕', ariaLabel: 'Close Astraeus', tip: 'Close Astraeus' });
  const clear = el('button', { type: 'button', class: 'nw-btn', textContent: 'New chat', tip: 'Start a new conversation.' });
  const readBtn = el('button', { type: 'button', class: 'nw-btn ask-read', textContent: 'Read This Chart', tip: 'Three agents read the live data (Orderflow: CVD, OFI, VPIN, walls · Cohorts: the Hyperliquid wallet groups · Structure: session TPO, funding, open interest) and a committee sums it up in three bullets. Data synthesis only, not financial advice.' });
  const left = el('span', { class: 'ask-left' });
  const log = el('div', { class: 'ask-log', role: 'log', ariaLive: 'polite', ariaLabel: 'Conversation' });
  const input = el('textarea', { class: 'ask-input', rows: 2, maxLength: 2000, placeholder: 'Ask Astraeus about your chart, a tool or the markets…', ariaLabel: 'Your question' });
  const send = el('button', { type: 'button', class: 'ask-send', textContent: 'Ask' });
  const chart = el('input', { type: 'checkbox', checked: true });
  // Directive 20 §5.1: the Neural Core. Its pace follows the live Market Stress score (VPIN, Kyle's lambda, OFI) and quickens while answering.
  const orb = makeOrb(104), coreText = el('small', { class: 'ask-core-text' });
  const core = el('div', { class: 'ask-core ryuu-flag-orb' }, orb.el, el('div', {}, el('b', { textContent: 'Neural Core' }), coreText));
  const paintCore = (): void => {
    const m = microNow(), sc = stressScore(m);
    orb.setStress(sc);
    coreText.textContent = sc === null ? 'Market Stress: reading the flow…' : `Market Stress ${sc}/100 · VPIN ${m.vpin === null ? 'n/a' : m.vpin.toFixed(2)} · liquidity ${m.fragility ?? 'n/a'}`;
  };
  setInterval(() => { if (!p.hidden && !switchedOff('orb')) paintCore(); }, 2000);
  const p = el('aside', { class: 'ask-panel', ariaLabel: 'Astraeus' },
    el('div', { class: 'nw-head' }, el('b', { textContent: 'ASTRAEUS' }), el('span', { class: 'ask-tag', textContent: 'AI ANALYST' }), el('span', { class: 'nw-sp' }), left, readBtn, clear, close),
    core,
    log,
    el('div', { class: 'ask-compose' }, input, el('div', { class: 'ask-row' }, el('label', { class: 'ask-chart', tip: 'Send a picture of the chart and its numbers with the question, so Astraeus can read it. Untick for general questions.' }, chart, ' Include my chart'), el('span', { class: 'nw-sp' }), send)),
    el('div', { class: 'nw-foot' }, 'Educational only. Astraeus explains what the chart shows; it does not tell you to buy or sell or give price targets. Data synthesis only · Not financial advice. AI can be wrong: check what it says.'));
  document.body.append(p);

  const save = (): void => { try { sessionStorage.setItem(KEY, JSON.stringify(turns.slice(-20))); } catch { /* kept for this view */ } };
  const bubble = (t: Turn): HTMLElement => {
    const b = el('div', { class: `ask-msg ${t.role}` });
    if (t.role === 'user') b.textContent = t.content; else if (isCommittee(t.content)) renderCommittee(b, t.content, false); else render(b, t.content);
    log.append(b); log.scrollTop = log.scrollHeight;
    return b;
  };
  const paint = (): void => {
    if (gated) { gate(gated); return; }
    log.replaceChildren();
    if (!turns.length) {
      log.append(el('div', { class: 'ask-hello' }, el('p', { textContent: 'Astraeus reads the chart you have open and explains it: the heatmap, walls, liquidation levels, flow and every indicator in the terminal. Ask it anything about crypto and the markets too.' }),
        el('div', { class: 'ask-sugg' }, ...SUGGEST.map(q => el('button', { type: 'button', class: 'nw-toggle', textContent: q, onclick: () => { input.value = q; void ask(); } })))));
    }
    turns.forEach(bubble);
  };
  /** Members only, or not launched yet: a card in place of the conversation, and the question box off. */
  const gate = (why: 'members' | 'soon'): void => {
    // Before launch the box still takes screens (sprint 4 §2.3), worked out in the browser; questions wait for Astraeus.
    gated = why; const screens = why === 'soon'; input.disabled = !screens; send.disabled = !screens;
    if (screens) input.placeholder = 'Screens work now: e.g. perps with OI up >5%, negative funding, near session low';
    log.replaceChildren(el('div', { class: 'ask-gate' },
      el('div', { class: 'ask-gate-mark', textContent: '✦' }),
      el('h3', { textContent: why === 'soon' ? 'Astraeus is coming soon' : 'Astraeus is for members' }),
      el('p', { textContent: why === 'soon'
        ? 'Our AI analyst is almost ready. It will read the chart you have open, explain every tool and indicator, and answer any question about crypto and the markets.'
        : 'Astraeus, our AI analyst, reads your chart, explains every tool and indicator and answers your questions about the markets. It is part of the Ryuu membership.' }),
      why === 'members' ? el('a', { class: 'ask-send ask-cta', href: '/signin', textContent: 'Sign in' }) : el('span', { class: 'ask-tag', textContent: 'COMING SOON' }),
      why === 'members' ? el('a', { class: 'ask-link', href: '/join.html', textContent: 'Not a member? Join Ryuu Capital →' }) : ''));
  };
  const note = (text: string): void => { log.append(el('div', { class: 'ask-note', textContent: text })); log.scrollTop = log.scrollHeight; };

  /** Sprint 4 §2.3: a screen asked in plain English is applied to the Confluence screener here, without the AI. */
  async function screenHere(q: string): Promise<boolean> {
    const words = await import('./screen-words.ts');
    if (!words.looksLikeScreen(q) || !words.parseScreen(q).understood.length) return false;
    if (!turns.length) log.replaceChildren();
    const mine: Turn = { role: 'user', content: q }; turns.push(mine); bubble(mine);
    void import('./workspace-tabs.ts').then(m => m.openApp('screener', 'MON'));
    const desk = await import('./desk.ts'), said = await desk.applyScreenText(q);
    const answer: Turn = { role: 'assistant', content: `Opened the Confluence screener with your filters.\n- ${said.replace(/^Applied: /, '').split(' · ').join('\n- ')}` };
    turns.push(answer); bubble(answer); save(); input.value = '';
    return true;
  }
  /** Sprint 4 §2.3: Read This Chart. Astraeus writes the three bullets when it is live; otherwise they are written here from the numbers. */
  async function readNow(): Promise<void> {
    if (busy || gated === 'members') return;
    const rc = await import('./read-chart.ts'), data = await rc.readChart();
    if (!data) { note('The chart is still loading. Try again in a moment.'); return; }
    // Directive 20 §5.2: three agents and a committee, unless the owner has switched the committee off (then the three bullets as before).
    if (!switchedOff('committee')) {
      const feed = await import('./cohort-feed.ts');
      feed.setCohortCoin(data.coin);
      const done = feed.useCohorts(() => {});
      setTimeout(done, 300_000);   // keep reading the groups a few minutes, for the next question
      for (let i = 0; i < 12 && !(feed.cohortView()?.accountsRead); i++) await new Promise(r => setTimeout(r, 500));
      const cohorts = feed.cohortSummary();
      if (gated === 'soon') {
        log.replaceChildren(); turns.length = 0;
        const answer: Turn = { role: 'assistant', content: rc.committeeOffline(data, cohorts) };
        turns.push(answer); bubble(answer);
        note('Written from the live numbers. Astraeus AI is coming soon.');
        return;
      }
      await ask('Read This Chart', { ...data, cohorts }, 'committee');
      return;
    }
    if (gated === 'soon') {
      log.replaceChildren(); turns.length = 0;
      const answer: Turn = { role: 'assistant', content: `**Read This Chart · ${data.coin} ${data.timeframe} · ${data.timeUtc} UTC**\n${rc.synthesize(data).map(b => `- ${b}`).join('\n')}` };
      turns.push(answer); bubble(answer);
      note('Written from the live numbers. Astraeus AI is coming soon.');
      return;
    }
    await ask('Read This Chart', data);
  }
  async function ask(asked?: string, live?: unknown, mode: 'read' | 'committee' = 'read'): Promise<void> {
    const q = (asked ?? input.value).trim();
    if (!q || busy) return;
    if (!live && await screenHere(q)) return;
    if (gated) { note('Astraeus AI is coming soon. Screens (e.g. "perps with negative funding") and Read This Chart work now.'); return; }
    busy = true; orb.setBusy(true); send.textContent = 'Stop'; if (!asked) input.value = '';
    if (!turns.length) log.replaceChildren();
    const mine: Turn = { role: 'user', content: q };
    turns.push(mine); bubble(mine);
    const answer: Turn = { role: 'assistant', content: '' };
    const out = bubble(answer); out.classList.add('typing'); out.textContent = chart.checked ? 'Reading your chart…' : 'Thinking…';
    controller = new AbortController();
    try {
      const [image, facts] = chart.checked || live ? await Promise.all([chartPicture(), chartFacts()]) : [null, { coin: currentCoin().coin, timeframe: store!.state.timeframe }];
      const context = live ? { ...facts, live } : facts;
      const r = await fetch('/api/ai', { method: 'POST', credentials: 'same-origin', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: trimTurns(turns), context, image, mode: live ? mode : undefined }) });
      const n = r.headers.get('X-Questions-Left');
      if (n !== null) left.textContent = `${n} left today`;
      if (!r.ok || !r.body) {
        const err = await r.json().catch(() => ({})) as { error?: string; code?: string };
        out.remove(); turns.pop();
        if (err.code === 'soon' && live) { gated = 'soon'; await readNow(); return; }
        if (err.code === 'members' || err.code === 'soon') { gate(err.code); return; }
        note(err.error ?? 'Astraeus could not answer just now. Try again.');
        return;
      }
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '', started = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const { events, rest } = readEvents(buf + value); buf = rest;
        for (const ev of events) {
          const d = ev.data as { t?: string; left?: number; error?: string };
          if (ev.event === 'text' && d.t) { if (!started) { started = true; out.classList.remove('typing'); } answer.content += d.t; if (isCommittee(answer.content)) renderCommittee(out, answer.content, true); else render(out, answer.content); log.scrollTop = log.scrollHeight; }
          else if (ev.event === 'done' && typeof d.left === 'number') left.textContent = `${d.left} left today`;
          else if (ev.event === 'error') note(d.error ?? 'Astraeus could not answer just now.');
        }
      }
      if (!answer.content) { out.remove(); turns.pop(); } else { if (isCommittee(answer.content)) renderCommittee(out, answer.content, false); turns.push(answer); save(); }
    } catch (error) {
      if ((error as Error).name === 'AbortError') { if (answer.content) { turns.push(answer); save(); } else { out.remove(); turns.pop(); } note('Stopped.'); }
      else { out.remove(); turns.pop(); note('Astraeus could not be reached. Check the connection and try again.'); }
    } finally {
      busy = false; orb.setBusy(false); controller = null; send.textContent = 'Ask'; out.classList.remove('typing');
    }
  }

  send.onclick = () => { if (busy) controller?.abort(); else void ask(); };
  readBtn.onclick = () => void readNow();
  askNow = q => { input.value = q; if (!busy && !gated) void ask(); };
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(); } };
  close.onclick = () => toggleAsk(store!, false);
  clear.onclick = () => { if (busy) controller?.abort(); turns.length = 0; save(); paint(); };
  addEventListener('resize', () => { if (open && panel) place(panel); });
  paint(); paintCore();
  void fetch('/api/ai', { credentials: 'same-origin' }).then(r => r.ok ? r.json() as Promise<{ member: boolean; live: boolean }> : null)
    .then(st => { if (st && !st.live) gate(st.member ? 'soon' : 'members'); }).catch(() => {});
  return p;
}
