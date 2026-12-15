# Terminal upgrade progress (Gemini spec, terminal only)

Spec: `F:\Ryuu Capital\Senior product strategist\ai_studio_code.txt`, refined in `docs/RYUU_TERMINAL_SPEC.md`. Audit: `docs/AUDIT_REPORT.md`.

## Rules check (Ryuu standing rules win over the spec)

| Spec says | Ryuu rule | Decision |
| --- | --- | --- |
| Paid-provider slots (HyperTracker, CoinGlass, Kaiko) | The owner won't pay for data | Free public exchange data only; no paid slots built |
| Macro box: VIX, MOVE, DXY, US10Y, NDX, ETF flows | No paid data; never scrape Farside; never use the SoSoValue key | Only what free public APIs give (e.g. ETH/BTC, USDT dominance from exchange data); the rest is left out |
| "Exhaustion Levels (InSilico-style port)" | No copying others' code or paid products | Our own exhaustion rule, designed from scratch |
| "Full parity with Marmot Mod", HyperTracker cohort names and layout | Our own builds only | Own design and names, from Hyperliquid's open data |
| Opt-in click-to-trade with exchange API keys | Market data and education only; never handle keys | Not built |
| Docker quant node, ClickHouse, Parquet | Site runs on Cloudflare Pages | Not built |
| "Zero-signup browser mode must stay" | The terminal is members-only (paywall on) | Paywall stays; the free local build is upstream's, untouched |
| Plugin SDK loading outside code | Security of a paid members' site | Not built; the existing script language is the safe way to extend |
| Historical regime matcher "forward return distributions" | No profit promises | Later, if at all, with "past behaviour, not a forecast" wording |
| "LMF" names in code | Everything visible is Ryuu Capital | Ryuu names in anything a member sees |
| Every feature | Each must be switchable in the back office | Every new feature gets an Office switch |

## Epic 1 (approved 2026-12-10, reviewed, published)

Spec: `docs/RYUU_TERMINAL_SPEC.md` (copy of Gemini's `ai_studio_code (1).txt`).

- [x] 1. **3-day and weekly candles** (`3d`, `1w`, keys 8 and 9). Built in UTC from daily candles on Binance's grid (3d from 2026-12-07 style starts, weeks from Monday 00:00 UTC; `src/shared/series.ts` `barStart`, used everywhere a bar start is worked out). Read only when chosen, not ahead. Office switch **Long candles** (`flag_longtf`). Test: `tests/ryuu-long-candles.test.mts`.
- [ ] 1b. **Monthly (1M) candles: deferred to the backlog** (owner, 2026-12-10). The chart assumes every bar is the same length (`bar += tfMs` in about 30 places); left untouched.
- [x] 2. **Yearly volume profile**: new period **Years** in Volume profile settings (lines and bar profiles), POC/VAH/VAL per calendar year in the chosen zone, from hourly candles (an estimate marked ≈, like months), at most 2 years. Own Office switch **Yearly volume profile** (`flag_yearvp`): off hides the Years row and draws nothing yearly. Test: `tests/ryuu-yearly-profile.test.mts`.
- [x] 2b. **600-day anchored VWAP check** (multi-page REST, live run 2026-12-10, `scripts/vwap-reach.mts`): Binance, Binance spot, Bybit, OKX, Coinbase all reach 400 days of hourly and 600 days of daily candles. No truncation; nothing to fix (reach is 10 years).
- [x] 3. **Exchange health**: PC: a dot on each exchange in the Mix menu (Live green / Catching up amber / Stale orange / Blocked red) with a tooltip. Phone and iPad (touch): a compact pill `● 7/7` in the bar that opens a per-exchange list on tap; on narrow phones it stands in for the plain connection dot. A geo-blocked exchange settles **red**: the engine calls a market blocked after 3 failed connections and a refused plain REST probe while other exchanges are live, and with nothing live one blocked market makes the exchange red even while a sibling market is still retrying (tested). Office switch **Venue health dots** (`flag_vhealth`). Test: `tests/ryuu-align-health.test.mts`.
- [x] 4. **Prices: Raw | USD-aligned** (Mix menu, kept per browser). Converts each exchange's quote (USDT, USDC, USD) into the chart market's quote, so the chart market never moves. Rates every minute from three **independent** free exchanges, each rate from that exchange's own prices only: Coinbase (USDT-USD; USDC via its USDT-USDC book), Kraken (USDT/USD, USDC/USD), Gemini (USDT/USD, USDC/USD mid). Median-of-3, any source >2% off the median dropped, needs 2 good sources, so with one exchange unreachable the two left are still two different exchanges (tested for each one down; two down = raw prices); older than 5 min = falls back to raw prices with an amber note "Rates unavailable: showing raw prices". Office switch **USD-aligned prices** (`flag_palign`). Test: `tests/ryuu-align-health.test.mts`.
- [x] 5. Office switches (4 new rows in Office > Flags), typecheck clean, tests, build, local check at phone (375), iPad (768) and PC (1440).

Side effects handled: the zoomed-out price line, the volume strip and the price-history service keep their timeframes up to a day and their own week grid (`BASE_TIMEFRAMES`, `epochGrid`); 3d/1w are chart candles only. New words translated in all 11 language packs.


Already done upstream (not rebuilt): gap resync, settings backup, rolling and anchored VWAPs, scripting, WASM kernels.

## Epic 2: Ryuu Microstructure Intelligence (GO 2026-12-10; built, waiting for the owner's review; not published)

Built in the order 4 → 3 → 2 → 1 with Gemini's six refinements. Each item has its own Office switch (Office › Site › feature switches).

| Item | What it does | Where | Office switch |
|---|---|---|---|
| 4. Cross-venue strip | USD spot premium (Coinbase USD vs USDT spot, USDT put in USD at the live stablecoin rate); spot-perp basis, raw `(perp − spot) ÷ spot` in bps and $, never annualised; depth impact for three notionals ($500k / $2M / $10M on majors, scaled to the coin's 2 % depth otherwise), ">visible book" when the book runs out | Row under the terminal bar on a PC; a one-line summary that opens on tap on phone/iPad | `flag_xstrip` |
| 4. Lead-lag | Cross-correlation of 250 ms moves over 2 min, lags up to 2 s, top 4 venues, fixed rings. A leader only if r ≥ 0.35, it beats the mirrored lag by ≥ 0.08 and both venues are fresh; else "No clear leader" | "Leading: …" chip in the strip | `flag_leadlag` |
| 3. Average order size | True order counts (Hyperliquid `n`, OKX books 4th field). A row's `sum(usd) ÷ sum(orders)`; "few large orders" / "many small orders" judged against this coin's own median and 90th percentile (no fixed $ line) | Order book (ladder) level popup | `flag_ordsize` |
| 2. Iceberg refills | Per fill venue: displayed size at the absorption price sampled every 200 ms; refills counted, efficiency = traded ÷ displayed drop; a drop under 2 % of traded is "Hidden reload" (never divided) | Absorption circle popup | `flag_iceberg` |
| 1. Committed Book | Per canonical price tick (≈1 bp, 1-2-5 grid, independent of the view's grouping): wall age, and churn = pulls after subtracting what traded there, weighed against the wall's size. Weight 0..1; "Persistent only" fades flickering walls on the ladder | Ladder settings › "Persistent only" | `flag_persist` |

Kernels: `crates/hlm-kernels` gains `persistence_update` and `cross_corr`. Both are stateless: JS owns every array. Their TypeScript twins are `shared/persistence.ts` and `shared/xvenue.ts`. The feeds worker loads the WASM kernel and uses the twin until it has loaded. Rust toolchain: `F:\Ryuu Capital\tools` (RUSTUP_HOME / CARGO_HOME there, wasm-bindgen 0.2.129 official release binary).

Tests: `tests/ryuu-epic2.test.mts` covers premium/basis, the lead-lag gate, impact tiers and ">visible book", order-size sums and thresholds, iceberg refills and the hidden-reload guard, and the Committed Book (fills ≠ pulls, canonical anchoring). It also runs the WASM ↔ TS parity tests and a 1,000,000-update fixed-memory test. `cargo test`: 15 pass.

Known limits: order counts exist only on Hyperliquid and OKX (others say nothing rather than guess). Iceberg reads native-tick books only (Hyperliquid's grouped book cannot say one price). Refill details are live-only and are not stored in the absorption archive, so no archive version change. The Committed Book draws on the ladder; the heatmap is history and the Committed Book is live, so it is not applied there.

### Original plan (Phase 0 audit)

### What the code has today (Phase 0 audit)

- **`crates/hlm-kernels`** (591 lines of Rust): four pure kernels (`spread_levels`, `raster_columns`, `blur_rows`, `merge_by_distance`). House rule in the crate: *the WASM module holds no state; JavaScript owns all state in flat typed arrays*. Loaded by `src/app/kernels.ts` (wasm-bindgen output in `src/app/wasm/`). Rust tests: `npm run test:wasm`.
- **Toolchain gap:** Rust (`cargo`) and `wasm-pack` are **not installed on this PC**, so new kernels cannot be compiled yet. One-time install (rustup + wasm32 target + wasm-pack, ~1 GB on F:). Every kernel also gets a plain TypeScript twin (as today), used when WASM is unavailable and by the tests.
- **Raster:** the heatmap's columns go through `raster_columns` (`kernels.ts`), so a per-cell weight (persistence) can be applied there without a second raster pass.
- **Absorption** (`src/shared/absorption.ts` 822 lines, `absorption-archive.ts`, `absorption-hours.ts`, `src/app/absorption.ts` 510): trade-only. It sums aggressive fills at one price and side within a window and keeps candidate groups per minute (bounded: `GROUPS_PER_MINUTE`). It never looks at the book, so there is **no iceberg/refill and no efficiency ratio** today.
- **Order-flow signals** (2026-12-09, `guide/indicators.ts` key `ofsig`): a script indicator labelling candles Absorption / Exhaustion / Divergence / Trapped from candle volume. It already uses the word "Absorption", so the new markers must not duplicate it (see item 2).
- **Microstructure gauges** (`guide/micro.ts`): OFI, VPIN and Kyle's-lambda fragility already exist. The depth-impact curve must sit beside these, not repeat them.
- **True order counts, checked live 2026-12-10:**
  - Hyperliquid `l2Book` gives `n` (orders per level), e.g. `{"px":"48180.0","sz":"7.60","n":34}`. Our adapter reads `px` and `sz` and drops `n` today.
  - **OKX** books (perp and spot) give the order count as the 4th field, e.g. `["48182.9","198.87","0","23"]`. Also dropped today.
  - Coinbase `level2_batch` (what we use) has **no** counts; its order-level feed is a firehose of every order, too heavy for a browser. Not used.
  - **Bitfinex is not connected** (no adapter). Its book has a count field, but adding a new exchange is new scope: optional later step.
  - Binance, Bybit, Bitget, Deribit, MEXC: no counts.
- **Cross-venue:** no spot premium, basis or lead-lag exists today (only funding in `funding.ts`). All inputs are already connected: Coinbase BTC-USD spot, USDT spot and perp books and trades.

### Plan (four items + QA), smallest first

1. **Committed Book filter** (`Liquidity: All | Persistent only`, heatmap deck).
   - New pure kernel `persistence_update(prev_age, prev_usd, cur_usd, dt, …) -> (age, churn, pull)` over the heatmap's fixed price grid. JavaScript keeps one reusable `Float32Array` per side (bins × exchanges, about 2×2,000×20 floats ≈ 320 KB), so memory is fixed and cannot grow over a long session; it is reset on coin change.
   - Per bin: resting age (seconds a wall has stayed within ±20% of its size), churn (size added+removed ÷ size traded there), and near-touch pull speed (USD pulled within 10 bps of mid per second).
   - "Persistent only" multiplies each cell by a 0.15-1 weight in `raster_columns`'s input: flickering walls dim, sticky walls stay bright. The tooltip says "resting 3m 12s · churn 4.1×".
   - Words: "flickering" / "persistent". It never says "spoof" (that is an accusation).
   - Office flag `flag_persist`.
2. **Iceberg refill and absorption efficiency** (extends `src/shared/absorption.ts`, no new module).
   - For each kept absorption group, also read the displayed book size at that price from the engine's books.
   - Count **refills**: the displayed size there dropping by a fill and coming back within 2 s, at least twice.
   - **Efficiency** = aggressive USD traded there ÷ drop in displayed USD there, shown with whether price held (stayed within 1 tick).
   - These fields are added to the existing group record and to the archive format, with a version bump so old recordings still read.
   - Markers: the existing absorption circles gain a small refill count (e.g. `↻3`) and a hover line. No second marker layer.
   - The candle labels of `ofsig` stay as they are (they are about candle volume, a different measure).
   - Office flag `flag_iceberg`.
3. **Average order size, Hyperliquid and OKX only** (labelled "true order counts: Hyperliquid, OKX").
   - Parse `n` and OKX's 4th field into an optional `orders` array next to each book level (the other exchanges leave it empty).
   - Average order size = USD ÷ orders, on ladder/DOM and heatmap hover.
   - Optional highlight: a level whose average order is ≥ $250k and ≥ 10× that book's median is marked "concentrated (few large orders)"; ≥ 100 orders averaging under $5k is marked "crowd (many small orders)".
   - Never shown for exchanges without counts (no guessing).
   - Office flag `flag_ordsize`.
4. **Cross-venue strip** (one line under the Ryuu bar, collapsible; on phone (375) and iPad (768) collapsed to a one-line summary that opens on tap).
   - **USD spot premium:** Coinbase BTC-USD mid vs the volume-weighted mid of USDT spot books. It uses the Epic 1 stablecoin rates, so it shows the true premium and not a USDT discount. In bps and $.
   - **Spot-perp basis:** perp mid vs spot mid, annualised from the current funding interval. Labelled "annualised from now, not a forecast".
   - **Lead-lag:** a new pure kernel `lead_lag(a, b, max_lag)` doing a cross-correlation of 250 ms returns over the last 2 minutes, at lags up to ±2 s, between the 3 to 4 biggest exchanges. Shows "Binance perp leading by ~300 ms" or "no clear leader". Ring buffers are fixed size.
   - **Depth impact (educational):** bps to fill $500k / $2M / $10M on aggregated bids vs asks right now, and which side is thinner. From the books the engine already merges, beside the existing fragility gauge.
   - Office flags `flag_xstrip` (whole strip) and `flag_leadlag`.
5. **QA:**
   - Translations: every new label added to all 11 packs in the same commit; the `app-i18n-packs` test enforces it.
   - Rust: `cargo test` for each kernel plus a long-run test (1 million updates, memory unchanged).
   - TypeScript twins tested against the Rust results on the same inputs; typecheck; full suite; build.
   - Local check at 375, 768 and 1440 widths, then the owner's review before publishing.

### Rule caveats

- Everything is computed in the browser from already-connected free exchanges. No paid data, no new external service (Bitfinex only if the owner approves a new adapter).
- Words describe what happened ("persistent", "flickering", "refilled 3×", "leading"), never trading calls, and never "spoof" or "manipulation". "Not financial advice" stays.
- Own designs and names; no third-party code planned (any permissive code used would be credited on the Licences page).
- Every item has its own Office switch.

Order proposed: 4 (no Rust needed except lead-lag) → 3 → 2 → 1 (needs the Rust toolchain).

- 2026-12-10 (owner): outside data credits ("Powered by MarketLens and HyperTracker", "Data: liquiditymapper.com") and those names taken off every visible surface (ryuuOnly() in src/app/i18n.ts, liq notes, cohorts page); Licences page members-only; new reticle emblem across site, terminal and icons.

## Epic 4: Member Desk Chat (`flag_chat`) (2026-12-15; built in lt-sync, not committed, waiting for the owner's review)
- Owner decisions: Discord removed now; D1 + polling first (Durable Objects and R2 images later on the same tables); the spec's five
  channels; no DMs; moderation = delete / pin / mute / ban / desk role plus an Office word list (links allowed).
- Server: `functions/_lib/chat.js` (rules + tables), `functions/api/chat.js` (members only via `readMember`; review sessions read only;
  visitors 401 -> the terminal's locked preview). Plain text only; per-user burst limit (5 in 15 s) and per-channel slow mode.
- Member area: `/chat` (`site/chat.html`, `assets/chat.js`, `assets/chat.css`). Terminal: Chat tab on the right edge (`src/app/chat/`).
- Office: Site > Feature switches > Member Desk Chat, and a Chat tab (channel modes, slow mode, blocked words, people).
- Legal: `docs/legal/desk-chat-terms-privacy-DRAFT.md` for the lawyer. Tests: `tests/ryuu-chat.test.mts`.
