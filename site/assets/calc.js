// Ryuu Capital (2026-12-08, directive 15 §1.3): the free position size, leverage and liquidation calculator (/tools). Size from the risk:
// the position whose loss at the stop equals the amount risked; the margin it takes at the chosen leverage; the liquidation price of an
// isolated USDT-margined perpetual (entry × (1 − 1/leverage + maintenance rate) for a long, × (1 + 1/leverage − maintenance rate) for a
// short, before fees); and whether the stop comes before it. All in the browser; the last inputs are kept on this device.
(function () {
  const host = document.getElementById('calc');
  if (!host) return;
  const KEY = 'ryuu-calc-v1';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  const st = Object.assign({ side: 'long', balance: 10000, riskMode: 'pct', risk: 1, entry: 100000, stop: 98000, tp: 106000, lev: 10, mmr: 0.5 }, saved);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ok = (v) => Number.isFinite(v);
  const money = (v) => ok(v) ? `$${v.toLocaleString('en-US', { maximumFractionDigits: v >= 100 ? 0 : 2 })}` : '—';
  const price = (v) => ok(v) && v > 0 ? (v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : v.toPrecision(6)) : '—';

  const form = el('form', 'calc-form'), out = el('div', 'calc-out');
  form.onsubmit = (e) => e.preventDefault();
  const field = (label, key, attrs) => {
    const l = el('label', 'calc-field'), i = el('input');
    i.type = 'number'; i.step = 'any'; i.value = String(st[key]); Object.assign(i, attrs || {});
    i.oninput = () => { st[key] = Number(i.value); run(); };
    l.append(el('span', null, label), i); return l;
  };
  const seg = (key, opts) => {
    const w = el('div', 'calc-seg');
    opts.forEach(([v, label]) => { const b = el('button', st[key] === v ? 'on' : '', label); b.type = 'button'; b.dataset.v = v; b.onclick = () => { st[key] = v; w.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === v)); riskLabel.textContent = st.riskMode === 'pct' ? 'Risk (% of balance)' : 'Risk ($)'; run(); }; w.append(b); });
    return w;
  };
  const riskField = field('Risk (% of balance)', 'risk', { min: 0 }), riskLabel = riskField.querySelector('span');
  riskLabel.textContent = st.riskMode === 'pct' ? 'Risk (% of balance)' : 'Risk ($)';
  form.append(
    seg('side', [['long', 'Long'], ['short', 'Short']]),
    field('Account balance ($)', 'balance', { min: 0 }),
    seg('riskMode', [['pct', 'Risk in %'], ['usd', 'Risk in $']]), riskField,
    field('Entry price', 'entry', { min: 0 }), field('Stop-loss price', 'stop', { min: 0 }), field('Take-profit price (optional)', 'tp', { min: 0 }),
    field('Leverage (×)', 'lev', { min: 1, max: 200 }), field('Maintenance margin (%)', 'mmr', { min: 0, max: 50 }),
  );

  const tile = (label, value, sub, cls) => { const t = el('div', 'calc-tile' + (cls ? ` ${cls}` : '')); t.append(el('span', null, label), el('b', null, value)); if (sub) t.append(el('small', null, sub)); return t; };
  function run() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private mode */ }
    const long = st.side === 'long', E = st.entry, S = st.stop, T = st.tp, L = Math.max(1, st.lev), m = (st.mmr || 0) / 100;
    const risk = st.riskMode === 'pct' ? st.balance * st.risk / 100 : st.risk;
    const warn = [];
    if (!(E > 0) || !(S > 0)) { out.replaceChildren(el('p', 'calc-warn', 'Enter an entry and a stop-loss price.')); return; }
    if (long ? S >= E : S <= E) { out.replaceChildren(el('p', 'calc-warn', long ? 'For a long, the stop goes below the entry.' : 'For a short, the stop goes above the entry.')); return; }
    const dist = Math.abs(E - S), size = risk / dist, notional = size * E, margin = notional / L, need = st.balance > 0 ? notional / st.balance : NaN;
    const liq = long ? E * (1 - 1 / L + m) : E * (1 + 1 / L - m);
    const rr = T > 0 && (long ? T > E : T < E) ? Math.abs(T - E) / dist : NaN;
    if (long ? liq >= S : liq <= S) warn.push(`At ${L}× the position would be liquidated (about ${price(liq)}) before the stop (${price(S)}). Lower the leverage or move the stop.`);
    if (margin > st.balance) warn.push(`The margin (${money(margin)}) is more than the balance at ${L}×.`);
    if (L * m >= 1) warn.push('With this leverage and maintenance rate the position is liquidated straight away.');
    out.replaceChildren(
      el('div', 'calc-tiles', null),
      ...warn.map((w) => el('p', 'calc-warn', w)),
    );
    out.firstChild.append(
      tile('Position size', `${size.toLocaleString('en-US', { maximumFractionDigits: size >= 100 ? 2 : 6 })} coins`, `${money(notional)} notional`),
      tile('Amount at risk', money(risk), `${(dist / E * 100).toFixed(2)}% to the stop`),
      tile('Margin at ' + L + '×', money(margin), ok(need) ? `Leverage the size needs on the whole balance: ${need.toFixed(2)}×` : ''),
      tile('Liquidation price (est.)', price(liq), `${(Math.abs(E - liq) / E * 100).toFixed(2)}% from entry`, warn.length ? 'bad' : ''),
      tile('Reward : risk', ok(rr) ? `${rr.toFixed(2)} R` : '—', ok(rr) ? `${money(rr * risk)} at the take-profit` : 'Add a take-profit beyond the entry'),
    );
  }
  host.className = 'calc';
  host.append(form, out);
  run();
})();
