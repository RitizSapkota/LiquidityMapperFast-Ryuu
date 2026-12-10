# Ryuu Capital Terminal — Master Upgrade Spec (Ryuu-Native)

> **Supersedes:** Generic Gemini spec. Fully aligned with `docs/AUDIT_REPORT.md` and `docs/PROGRESS.md` standing rules.

---

## 0. Standing Rules & Engineering Guardrails (Non-Negotiable)

1. **100% Free Public Data Only:** Only public exchange WebSockets/REST APIs and open on-chain data. Never build paid API slots (no CoinGlass, HyperTracker, Kaiko, SoSoValue) and never scrape restricted sites (no Farside).
2. **100% Original Ryuu Capital IP & Branding:** No copying Marmot Mod, HyperTracker names/layouts, InSilico code, or LM Plus (`VITE_RYUU_PLUS_DATA=false`). All member-visible labels, cohort names, and indicators use original Ryuu Capital naming and first-principles math.
3. **Market Data & Education Only:** Never handle user exchange API keys, wallet signing, or order execution. Any historical pattern/replay analysis must carry clear educational framing (*"Historical behaviour for educational study, not a forecast"*).
4. **Cloudflare Pages / Browser-First Architecture:** No Docker, ClickHouse, or persistent database server assumptions. Heavy computation runs in Web Workers and existing Rust/WASM kernels (`crates/hlm-kernels`); local persistence uses browser storage (`IndexedDB` / `OPFS`).
5. **Security & Paywall Intact:** Members-only paywall stays untouched. Never load untrusted external JS plugins—extend safely through Ryuu’s existing sandboxed script interpreter (`src/app/script/lang/`).
6. **Back-Office Switch + Responsive QA Gate:** Every new feature MUST ship with:
   - An **Office switch** (toggleable in the back office, default-safe).
   - Unit / smoke tests + `tsc` + production build passing.
   - Layout verification at **Phone, iPad, and PC** viewports before asking to publish.

---

## 1. Epic Plan (Incremental, High-Impact Delivery)

### EPIC 1: Chart Horizons, Venue Health & Stablecoin Alignment *(Approved — Ready to Build)*
1. **Longer Candles (`3D`, `1W`, `1M`)**
   - Extend `src/shared/series.ts`, timeframe menu, and chart series loaders.
   - Use native exchange candles where served; fall back to deterministic UTC aggregation (`1M` aligned to calendar month `1st 00:00 UTC`).
2. **Yearly Volume Profile & 600-Day Anchored VWAP Audit**
   - Add `Yearly` period to `src/app/traded/` (POC + Value Area) alongside day/week/month/sessions.
   - Audit `src/app/anchors/` pagination across major venues (Binance, Bybit, OKX, Coinbase) to confirm anchored VWAP reliably reaches **≥600 days** back; fix pagination/stitching if truncated.
3. **Per-Venue Health Badge**
   - Map existing adapter statuses (`venue-notice.ts`) to a clear 4-state indicator: **Live (green) / Catching up (amber) / Stale (orange) / Blocked (red)**.
   - **PC:** Individual dot per active venue with status tooltip. **Phone/iPad:** Compact summary pill (`● 19/20`) expanding to per-venue list on tap.
4. **Stablecoin Price Alignment (`Prices: Raw | USD-aligned`)**
   - Convert `USDT` and `USDC` venue prices to `USD` using live free public `USDT/USD` and `USDC/USD` rates so walls on Coinbase (USD) and Binance/Bybit/OKX (USDT) stack accurately.
   - Use a **median-of-3 public USD sources** sanity guard (rejecting >2% 1-second glitches) with graceful fallback to `1.0` + subtle warning if rate feeds are stale.
5. **Office Switches, Tests & Multi-Viewport QA**
   - Add Office switches for items 1–4, deterministic tests, typecheck, build, and Phone/iPad/PC check.

---

### EPIC 2: Ryuu Microstructure Intelligence (Powered by `crates/hlm-kernels` Rust/WASM)
*Zero paid data—extracting institutional intent from the ~20 free adapters already connected.*

1. **Ryuu Liquidity Persistence ("Committed Book") Filter**
   - Implement in `crates/hlm-kernels` (Rust/WASM): track per-price-bucket **resting age**, **cancel-to-fill churn**, and **near-touch pull velocity** (liquidity pulled within `<10 bps` of mid).
   - Add heatmap toggle: **`Liquidity: All | Persistent Only`** — visually dims flickering spoofing/churn walls and highlights sticky resting liquidity.
2. **Deep Absorption & Iceberg Refill Upgrade**
   - Upgrade existing `src/app/absorption.ts` & `src/shared/absorption*.ts` to track **iceberg refill counts** and **Absorption Efficiency Ratio** (`Executed Aggressive Volume ÷ Net Displayed L2 Drop` paired with price hold).
   - Plot crisp absorption intensity markers directly on candles/footprint.
3. **Free Order-Concentration Layer ("Whale vs. Crowd")**
   - Leverage free native order-count fields where venues already publish them (e.g., Hyperliquid public `l2Book` order count `n`, plus Bitfinex raw `R0` / Coinbase order-level feeds where enabled).
   - Compute **Average Order Size (`USD ÷ order count`)** per price level and expose it on DOM/heatmap hover and via an optional concentration highlight—distinguishing 1 large participant from 200 retail orders at zero data cost.
4. **Cross-Venue Premium, Basis & Depth-Impact Strip**
   - Live **USD Spot Premium** (Coinbase USD vs. aggregated USDT spot/perp in bps & `$`) and **Spot-vs-Perp Annualized Basis**.
   - **Venue Lead-Lag Indicator** (Rust/WASM rolling cross-correlation): shows which venue is currently leading short-term price moves.
   - **Educational Depth Impact Curve**: calculates exact bps required to clear `$500K / $2M / $10M` on aggregated bids vs. asks right now, highlighting directional thinness.
5. **Office Switches & Responsive QA** (compact collapsible strip on Phone/iPad).

---

### EPIC 3: Ryuu Options Dealer Gamma (GEX) & Crypto Volatility Context (100% Free Public APIs)
*Institutional derivatives structure using free public Deribit, OKX, and Bybit endpoints.*

1. **Options Dealer Gamma Exposure (GEX) Y-Axis Profile**
   - Fetch free public BTC & ETH option chain OI/IV from **Deribit** (and optional OKX/Bybit public endpoints).
   - Compute Black-Scholes `Gamma`, `Vanna`, and `Charm` in `crates/hlm-kernels` (Rust/WASM).
   - Plot **Net GEX horizontal bars directly on the chart’s right price Y-axis** beside the DOM/heatmap, marking:
     - **Gamma Flip Level** (transition zone between volatility dampening vs. amplification)
     - **Major Call & Put Concentration Walls** and **Max Pain** (by next expiry / all expiries).
   - Add compact **25Δ Skew & IV Term Structure** mini-panel.
2. **Crypto-Native Regime Strip (Zero Paid Macro Feeds)**
   - Built strictly from free public exchange APIs:
     - **Deribit DVOL** (BTC & ETH Implied Volatility Index — crypto’s native VIX, 100% free via Deribit public API).
     - **Spot vs. Perp Volume Share %** (spot-driven vs. leverage-driven regime).
     - **Aggregated Perp Funding Thermometer** & **OI Change (1h / 24h)**.
     - **Cross-Asset Crypto Ratios**: `ETH/BTC`, `SOL/BTC`, and live `USDT/USD` stability peg monitor.
3. **Office Switches & Responsive QA** (GEX toggle cleanly hidden/compact on narrow screens).

---

### EPIC 4: Original Ryuu Position Stress Map & Cohort Flow (Hyperliquid Open Data)
*Building on Ryuu’s existing Hyperliquid open-data cohort foundation—100% original Ryuu taxonomy, layout, and math.*

1. **Original Ryuu Cohort Flow Engine (`1m / 5m / 15m / 60m`)**
   - Use **original Ryuu Capital tier names** (never copying third-party cohort names), e.g.:
     - Performance tiers: *Apex, Disciplined, Neutral, Pressured, Distressed*
     - Size tiers: *Tier I (Institutional-Scale) → Tier V (Retail-Scale)*
   - Track rolling net aggressive flow per cohort over `1m / 5m / 15m / 60m` with a **rolling baseline multiple (`Nx typical`)** to flag genuine outliers.
   - Add **Ryuu Performance Flow Divergence** sub-pane: compares net flow share (`%` of venue volume) of top-performing vs. distressed cohorts, plotting clean divergence markers when they oppose each other.
2. **Ryuu "Price Stress & Liquidity Cushion" Interactive Simulator**
   - Dockable panel with a draggable horizontal target line on the chart + default distance steps (`±1%, ±2%, ±3%, ±5%, ±10%`) + automatic rows for **active VWAPs, Yearly/Monthly POCs, and member-drawn horizontal levels**.
   - Pairs open-data position trigger pressure against **live aggregated resting order-book depth** across the exact price range:
     - Computes **Liquidity Cushion Ratio** (`Estimated Trigger Pressure ÷ Opposite Resting Book Depth`), flagging **Thin Air-Pocket Zones** vs. **Well-Cushioned Zones**.
   - Strictly educational framing; hover inspector shows original Ryuu cohort breakdown & largest single cluster share where open data permits.
3. **Office Switches & Responsive QA**.

---

### EPIC 5: Original Ryuu Technical Indicators & In-Terminal Radar
1. **Ryuu Auto-Divergence Engine**
   - Original pivot-based divergence detector running across **RSI, CVD, and OI-Delta**, drawing clean lines simultaneously on price and sub-pane immediately upon candle close (zero repaint after close).
2. **Ryuu Order-Flow Exhaustion Engine (Original First-Principles Design)**
   - Designed from scratch—combines **(a)** consecutive directional displacement normalized by ATR, **(b)** delta/volume deceleration (effort vs. result), and **(c)** resting book absorption confirmation.
   - Marks structural exhaustion zones and draws persistent unmitigated horizontal reference levels until price revisits them.
3. **In-Terminal Slide-Out Market Radar Drawer**
   - Bring Ryuu’s existing `/screener` intelligence inside a fast slide-out drawer right inside the terminal (shared worker / lightweight ticker stream) featuring:
     - **RVOL**, **Order-Flow Signals**, **Funding Extremes**, **Spot-vs-Perp Divergence**, and **BTC-Beta Residual (`r_coin - β · r_BTC`)** to surface coins moving independently of Bitcoin.
   - One-click switch loads the coin straight into the terminal chart.
4. **Multi-Tab Shared Connection Pool (`SharedWorker` / `BroadcastChannel`)**
   - Let PC/multi-monitor members open 2–4 terminal tabs (e.g., BTC + ETH + SOL + Radar) sharing **one unified WebSocket pool** with optional synchronized crosshairs—slashing bandwidth and exchange rate-limit load.
5. **Office Switches & Responsive QA**.

---

### EPIC 6: Deeper Safe Scripting, Smart Alerts, Local OPFS Replay & Snapshot Cards
1. **Expand Ryuu’s Sandboxed Script Language (`src/app/script/lang/`)**
   - Expose safe, read-only microstructure getters inside the existing step-limited interpreter (no `eval`, no outside JS plugins):
     - `book.persistentImbalance(bps)`, `book.avgOrderSize(side, bps)`, `absorption.score()`, `gex.flip()`, `vwap.rolling(days)`, `cohort.divergence()`, `exhaustion.signal()`.
2. **Upgraded Compound Alerts (`src/app/notify/`)**
   - Enhance open-tab Telegram, Discord, and `ntfy` alerts with:
     - **Baseline Anomaly Alerts** (e.g., cohort or volume surge `≥ Nx typical`).
     - **Compound Structure Rules** (e.g., *Price within 0.5% of GEX Wall / Yearly POC + Absorption Spike + Persistent Book Lean*).
     - Clean **Ryuu-branded formatted alert messages** with optional auto-attached chart image snapshot.
3. **Browser-Native Local History & Educational Rule Study (`OPFS` + `crates/hlm-kernels`)**
   - Use browser **Origin Private File System (OPFS)** with compact Rust/WASM delta compression so members can optionally archive and replay multi-day local order-book sessions right inside Chrome/Edge/Safari on Cloudflare Pages.
   - Add an **Educational Script Study Mode** over recorded local replay history (inspecting historical signal occurrences and structural context—explicitly labeled *"Past behaviour for educational study only; not a forecast or trading advice"*).
4. **One-Click Annotated Ryuu Chart Snapshot Card**
   - Instant client-side high-DPI PNG export combining the active chart, Ryuu watermark, key active levels (VWAPs, POC, GEX Flip), and a compact deterministic plain-English **Market Structure Summary** box (e.g., *"Spot-led buying · Positive Coinbase premium · Resting bid persistence elevated"*), ready to share in Ryuu’s member community.
5. **Office Switches & Responsive QA**.

---

## 2. Standard Verification Checklist (Every Epic / PR)

Before marking any item complete in `docs/PROGRESS.md`:
- [ ] Every new feature has an **Office switch** verified in both `ON` and `OFF` states.
- [ ] Zero third-party brand names, paid API keys, or execution/key-handling code introduced.
- [ ] Unit tests cover math edge cases (empty book, zero volume, stale rate, NaN/Inf, UTC month boundaries).
- [ ] `npx tsc --noEmit`, `npm test`, and production Cloudflare Pages build pass cleanly.
- [ ] Verified visually at **Phone (390px)**, **iPad (768–1024px)**, and **PC (1440px+)** sizes.
- [ ] `docs/PROGRESS.md` updated; wait for owner approval before publishing.