import { el } from '../dom.ts';
import { togglePanel, type Panel } from '../ui.ts';
import type { Store } from '../store.ts';
import { ryuuPlusData } from '../ryuu.ts';
import { PLUS_NAME } from '../plus/name.ts';
import { DELTA_DEFAULTS } from '../delta/settings.ts';

/**
 * Ryuu Capital (2026-12-05): "Five questions it answers". Each question is said in plain words, with the switch that puts its answer on the
 * chart one click away; under them, what else the chart can draw. The questions whose data belongs to the Ryuu+ layers (stops, the traders'
 * groups) say so and stay off while those layers are (ryuu.ts). In English, as the guide is (guide/ is not in the language packs).
 */
type Answer = { q: string; a: string; button: string; run: (store: Store) => void } | { q: string; a: string; plus: true };

const QUESTIONS: readonly Answer[] = [
  {
    q: 'Where would leveraged positions be liquidated?',
    a: 'Right of the last candle, the liquidation levels show where leveraged positions on Hyperliquid would be closed by force: shorts above the price, longs below, brighter bands for more dollars. Point at a level to read the dollars there, how many positions, the largest one and how far away it is.',
    button: 'Show liquidation levels',
    run: store => { const l = store.state.liqLevels; store.set({ liqLevels: { ...l, on: true, column: true, liq: true } }); },
  },
  {
    q: 'Where do the stops sit?',
    a: 'Resting stop losses and take profits drawn on the map in colours of their own, over the liquidation levels or in lanes beside them: where a move would set off a wave of orders.',
    plus: true,
  },
  {
    q: 'What gets liquidated if price goes there?',
    a: 'The same levels added up. Point anywhere on the liquidation column and the box reads what would be liquidated on the way there, longs against shorts, and how heavy one side is next to the other.',
    button: 'Show the liquidation column',
    run: store => { const s = store.state; store.set({ liqLevels: { ...s.liqLevels, on: true, column: true, liq: true }, show: { ...s.show, mirror: true } }); },
  },
  {
    q: 'Who is opening and who is closing?',
    a: 'Open interest from the perpetual markets added together, and each candle\'s change split into new longs, new shorts, longs closed and shorts closed. It is an estimate, and the pane says so.',
    button: 'Show new longs and shorts',
    run: store => { const s = store.state; store.set({ show: { ...s.show, delta: true, oi: true }, delta: { ...DELTA_DEFAULTS, ...s.delta, style: 'nlns' } }); },
  },
  {
    q: 'Are the winners long or short?',
    a: 'Traders grouped by what they have made or lost over their lifetime and by account size, with each group\'s longs, shorts and long share: whether the money that wins is buying or selling.',
    plus: true,
  },
];

type Extra = { name: string; is: string; button?: string; run?: (store: Store) => void; scripts?: true };
const EXTRAS: readonly Extra[] = [
  { name: 'Volume profile', is: 'Where the most traded, with the point of control and value area.', button: 'Show', run: s => s.set({ show: { ...s.state.show, profile: true } }) },
  { name: 'VWAP', is: 'Session VWAP with bands, and anchored VWAPs at any candle.', button: 'Show', run: s => s.set({ vwap: { ...s.state.vwap, on: true } }) },
  { name: 'Key levels', is: 'Previous day, week and month highs and lows.', button: 'Show', run: s => s.set({ keyLevels: { ...s.state.keyLevels, on: true } }) },
  { name: 'RSI with divergences', is: 'RSI under the chart, divergences marked on the price and the RSI as soon as the candle closes.', scripts: true },
  { name: 'Exhaustion levels', is: 'Where a long run of closes ended at a fresh extreme, and the level it left behind.', scripts: true },
  { name: 'Footprint', is: 'What was bought and sold at each price inside a candle.', button: 'Show', run: s => s.set({ show: { ...s.state.show, footprint: true } }) },
  { name: 'TPO', is: 'Market profile: how long price spent at each level.', button: 'Show', run: s => s.set({ tpo: { ...s.state.tpo, on: true } }) },
  { name: 'Funding', is: 'Funding and premium, venue by venue.', button: 'Show', run: s => s.set({ show: { ...s.state.show, funding: true } }) },
];

function button(label: string, onclick: () => void, disabled = false): HTMLButtonElement {
  const b = el('button', { type: 'button', class: 'q-btn', textContent: label, onclick });
  b.disabled = disabled;
  return b;
}

/** The Five questions panel, under `anchor`. `openScripts` opens the Scripts panel, where the two script-drawn extras are added. */
export function toggleQuestions(anchor: HTMLElement, store: Store, openScripts?: () => void): Panel | null {
  return togglePanel(anchor, { title: 'Five questions it answers', width: 420, align: 'right' }, (_tools, body) => {
    body.classList.add('questions-body');
    const plusOn = ryuuPlusData();
    QUESTIONS.forEach((item, i) => {
      const done = el('span', { class: 'q-done', textContent: '' });
      const action = 'plus' in item
        ? (plusOn
          ? button('Show it', () => { const l = store.state.liqLevels; store.set({ liqLevels: { ...l, on: true, column: true, stops: true, takes: true } }); done.textContent = 'On'; })
          : el('span', { class: 'q-plus', textContent: `${PLUS_NAME} · coming soon` }))
        : button(item.button, () => { item.run(store); done.textContent = 'On'; });
      body.append(el('section', { class: 'q-item' },
        el('div', { class: 'q-num', textContent: String(i + 1) }),
        el('div', { class: 'q-text' }, el('strong', { textContent: item.q }), el('p', { textContent: item.a }), el('div', { class: 'q-act' }, action, done))));
    });
    body.append(el('h4', { class: 'q-head', textContent: 'Also on the chart' }));
    for (const x of EXTRAS) {
      const act = x.scripts
        ? button('Add in Scripts', () => openScripts?.(), !openScripts)
        : button(x.button ?? 'Show', () => { x.run?.(store); act.textContent = 'On'; });
      body.append(el('div', { class: 'q-extra' }, el('div', {}, el('b', { textContent: x.name }), el('span', { textContent: x.is })), act));
    }
    body.append(el('p', { class: 'fine', textContent: 'Every layer can be switched off again from the Chart and Panels decks. Not financial advice.' }));
  });
}
