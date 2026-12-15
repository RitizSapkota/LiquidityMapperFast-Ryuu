# Liquidity Terminal

By **Ryuu Capital**. A live liquidity heatmap, order book and footprint for crypto: the books of up to eleven spot and perpetual
markets on one map, for about 150 coins, Bitcoin first. It runs in your browser, with no sign-up.

## Credits

Liquidity Terminal is a fork of [LiquidityMapperFast](https://github.com/Karlheinzniebuhr/LiquidityMapperFast) by Karl, released under the
MIT licence (see [LICENSE](LICENSE), which keeps the original copyright notice).

The recorded history and the Hyperliquid liquidation levels the page reads from `liquiditymapper.com` are **not** covered by that licence.
Wherever that data appears, the credit **Data: liquiditymapper.com** (linked to <https://liquiditymapper.com/>) must be shown; the About
panel carries it. Before publishing, read its terms, or run your own recorder and levels service and point the page at them.

## Before publishing

- Replace the placeholder address `https://ryuucapital.example/` in `src/app/author.ts` with the real one.
- `src/app/public/terms/`, `privacy/` and `refunds/` are still the original project's legal pages; write your own or remove them.
- Plus (the original's paid tier) is hidden while it is free. Do not sell it: its checkout and servers belong to the original author.

## Run

---

## Features

### Heatmap, Order Book & Depth

- **Aggregated or single-venue heatmap**: resting order books across every enabled spot and perpetual market converted to USD (with coin-unit scaling toggle) on a shared 1-2-5 price grid (~0.02% of price), sampled every 5 seconds and averaged into sparse minute columns.
- **Size & Sides rendering**: sequential log-scale **Size** colour ramp (default) or two-hue linear **Sides** ramp, controlled by a single **Contrast** slider (`-100` to `100`, baseline `50`) plus a live LED **frame-rate meter** in the status bar.
- **Liquidity Tracker (`LT`)**: distance-weighted bid and ask USD size, `2^(-d / half-life)` where `d` is distance in basis points from the touch (so venues with different tick sizes agree), with configurable half-life, min/max bin size, per-level average, and line or imbalance modes recomputed live from the minute columns.
- **Order book ladder & profile**: live bids/asks beside the chart with smooth scroll/drag price regrouping, compact/aggregated/single-venue views, per-venue share/rank hover readouts, **Venue lines** across the map, and **Pull/Stack** resting delta cues.
- **Mirror hover comparison**: hovering the profile column or order book frames symmetric bid/ask bands at equal distance from the mark price, labels cumulative USD size on each side, dims the rest, and shows which side dominates.
- **Depth pane (`Order book` or `Levels`)**: tracks aggregated resting liquidity or Hyperliquid BTC liquidation levels over time by distance band; hovering or clicking a row in the Depth table lights its matching band across both the chart and the map. Multiple Depth panes can be added side by side to compare cohorts or kinds.

### Order Flow & Execution

- **Flow column (`By venue`, `By size`, `Tape`)**:
  - **By venue**: per-exchange cumulative volume delta (spot and perpetuals in distinct colours) with window ranking and a synced hover cursor showing net flow, buy/sell breakdown, and volume share.
  - **By size**: six order-size bands showing separate spot and perpetual running delta.
  - **Tape**: real-time market orders rendered as clock-aligned multi-second blocks (default 1 s) or as an **Each order** stream (continuing backward through recorded orders from $25K with explicit gap markers), paired with an inspector pane.
- **Footprint & rejected aggression**: per-candle volume/delta clusters on the chart with optional cues highlighting rejected aggressive buying and selling.
- **Bar stats, Delta & CVD candles**: tabular per-candle statistics beneath the chart alongside candle delta and cumulative volume delta series.
- **Flow history**: multi-row anomaly-scored strip tracking liquidations split by side, open-interest change, and six order-size bands on a square-root scale.
- **Trade bubbles & Absorption**: scaled market-order bubbles and absorption marks drawn directly on the map, keyed to immutable versioned snapshots for smooth panning.

### Derivatives & Liquidation Levels

- **Cross-exchange derivatives panes**: open interest (exchange public history plus live 1-minute samples and Binance daily archives), funding (completed settlements, accruing rate, premium, and who opened), long/short ratios, and exchange liquidations.
- **Hyperliquid BTC levels**: live and historical **Liquidation levels**, **Stop loss**, and **Take profit** levels (shown with dashed strokes on their own side-swapped lane so they never distort the liquidation curve), plus trader cohort splits (**Everyone**, **+PnL**, **−PnL**, 2- and 3-column layouts) and Hyperliquid long/short wallet/dollar ratios.

### Chart Analysis, Replay & Scripting

- **VWAP & anchored profiles**: session, rolling, and fixed/calendar-anchored VWAP lines with deviation bands.
- **TPO (Market Profile) & Volume profile**: period profiles with point of control (POC), value area, initial balance, hollow rows for secondary venues, and instant fold/unfold (`U`); shared anchor rules for Volume profile.
- **Key levels**: automatic hourly/daily/session reference levels with non-overlapping price-axis tags.
- **Drawing tools (`D`)**: eight tools on the left rail — **level / ray**, **zone**, **trend line**, **vertical line**, **note** (with leader line), **Fib retracement** (`0.236`–`0.786`), **parallel channel**, and **long / short position** (entry, stop, target) — with undo/redo (`Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y`).
- **Range tool (`X`)**: drag any time span to inspect a synchronous, coverage-aware summary from every visible pane (map, OI, Delta, Bar stats, Long/Short, Funding, Depth, Liquidity Tracker, and Scripts).
- **Go to (`G`) & Replay**: jump to any recorded timestamp and replay history as if it were live at `1×`, `10×`, `60×`, or `300×` speed with live candle reconstruction.
- **Sandboxed Scripts VM**: write, preview on hover, import, and export custom indicators in a clean-room zero-`eval` interpreter running in a Web Worker. Features prototype-less objects, per-step and allocation budgets, wall-clock deadlines, incremental live-bar execution, and constant-time rolling windows over up to **100,000 candles** (10,000 default on desktop, 2,000 on phones). Includes **Copy for AI** plus published [script reference](src/app/public/script-reference.md) and optional read-mostly browser agent tools (`document.modelContext`).

### Alerts, Personalization & Mobile

- **Highlights (`H`)**: one consistent anomaly rule across every pane that lifts unusual bars above quiet baseline activity.
- **Sounds & Glass Waves**: configurable audio cues on large market-order sweeps and rare panel events, plus optional **Waves** WebGL glass panels that illuminate on large orders.
- **Notify (desktop & phone alerts)**: browser notification pop-ups and messages to your own **Telegram** bot, **ntfy** topic, or **Discord** webhook, sent directly by a Web Worker in your open tab (no server holds your tokens or watches your alerts; tokens are excluded from layout backups).
- **Screenshot annotator (`S`)**: capture and annotate the current chart straight from the browser.
- **Layouts & backups**: six ready-made layouts (**Default**, **Map only**, **Order book**, **Order flow**, **Positioning**, **Everything**) plus custom saved layout cards, draggable splitters, and JSON backup/restore.
- **23 themes in 4 frames**: Text mode (**Terminal**, **Amber**, **Blue Mode**), Bevel (**Classic 95**), Paper (**Latte**, **Parchment**, **Newsprint**, **Blush**), and crisp light/dark palettes including **Colour-blind safe, light** (default) and **High contrast, light** — plus a built-in theme editor.
- **12 languages**: English, Spanish, German, French, Portuguese, Italian, Russian, Ukrainian, Turkish, Chinese, Japanese, and Korean — auto-detected from browser preferences and applied to every canvas label, popup, tooltip, and the built-in **Guide**.
- **Phones & tablets**: dedicated responsive layouts with portrait bottom tab bar (**Liq**, **Tape**, **Flow**, **Map**, **Book**), landscape side rail, and memory-bounded history import so mobile browsers stay stable. First-time visitors also get a one-minute **Tour**.

---

## How It Works

The app runs in **two modes** behind the same `DataSource` interface:

```text
Browser-only (default on static hosts)
  exchange WebSockets / REST ─▶ feeds.worker.ts (src/shared/Engine) ─▶ IndexedDB (24 h)
                                        │
                                        ▼
                       raster worker + Rust/WASM ─▶ WebGL2 / 2D canvas

Optional local server (BTC recording)
  exchange feeds ─▶ LiveFeedManager ─▶ v2 recorders (src/server/v2, SQLite 7 d)
                                        │
                 /api/v2/columns + /api/v2/ws (binary, ~4 Hz)
                                        │
                                        ▼
                       raster worker + Rust/WASM ─▶ WebGL2 / 2D canvas
```

| Aspect | Browser-only (`liquiditymapper.com` / `dev:client`) | Local server (`npm run dev` / `npm run live`) |
| --- | --- | --- |
| **Where feeds connect** | Directly from your browser in a Web Worker | Single Node.js process bound to `127.0.0.1:8787` |
| **Coins** | 147 coins (BTC + alts listed on ≥ 9 default markets) | Records **BTC**; other coins automatically use browser mode |
| **Venues** | Up to **12** markets (11 recommended defaults + MEXC) | Up to **29** markets across **20** exchanges |
| **Local retention** | **24 hours** per coin in IndexedDB (single-tab Web Lock) | **7 rolling days** in SQLite (`data/runtime/`, ~2 GB disk) |
| **Records while tab closed** | No (tab must stay open) | Yes (while the server process runs) |
| **Hosting needed** | Any HTTPS static host (Cloudflare Pages, etc.) | Local machine (or a dedicated small VPS) |

On startup, the local server streams stored history in short non-blocking turns (`StartGate` holds `/api/v2/*` queries while `/api/v2/ready` responds immediately) so a page never falls back to browser mode mid-boot.

---

## Supported Markets & Coins

### Browser Markets (12 markets, 7+1 exchanges)

The default set enables **11 spot and perpetual markets** chosen for 24 h volume, open interest, and deep, fresh public books:

| Exchange | Perpetual | Spot | Enabled by default |
| --- | :---: | :---: | :---: |
| **Binance** | ✓ | ✓ | Yes |
| **Bybit** | ✓ (full-depth book) | ✓ (full-depth book) | Yes |
| **OKX** | ✓ | ✓ | Yes |
| **Bitget** | ✓ | ✓ | Yes |
| **Hyperliquid** | ✓ | — | Yes |
| **Deribit** | ✓ (full ungrouped book) | — | Yes |
| **Coinbase** | — | ✓ | Yes |
| **MEXC** | ✓ (20 levels) | — | Optional (off by default) |

- **Why Gate.io and MEXC are not in the default set**: both carry significant volume but expose only shallow public book snapshots.
- **Geo-restriction handling**: Binance spot automatically falls back to `data-api.binance.vision` / `data-stream.binance.vision` (port 443) when primary endpoints refuse; if a venue remains unreachable from your region, the page flags it and suggests a VPN while keeping other venues running.
- **Local server additions (up to 29 markets across 20 exchanges)**: adds Gate.io, Kraken, KuCoin, HTX, Bitfinex, BitMEX, Crypto.com, Bitstamp, WhiteBIT, Phemex, dYdX, and Aster on BTC.

### Coins (147 listed)

Any coin listed on at least **9 of the 11** default markets (with price agreement within 2% after unit normalisation such as `1000PEPE` / `kPEPE` and OKX contract sizes) enters `src/app/public/coins.json` (rebuilt daily in CI at 03:17 UTC). All trade, bubble, absorption, footprint, sound, and tracker size thresholds scale automatically with the square root of the coin's 24 h volume ratio against BTC (`×1`, `×0.4`, `×0.1`, `×0.04`, `×0.01`) so settings carry cleanly across coins. See [docs/coins.md](docs/coins.md).

---

## Quick Start

Requires **Node.js 22.13+** (on the 22 line) or **23.4+** — current LTS recommended (`node:sqlite` is built in).

```powershell
git clone https://github.com/RitizSapkota/LiquidityMapperFast-Ryuu.git
cd LiquidityMapperFast-Ryuu
npm install
npm run dev:client   # the page alone, reading the exchanges from your browser: http://localhost:5173
npm run dev          # builds, then starts the local server (it keeps a week of history once it runs): http://127.0.0.1:8787
npm run live         # starts the built server again, without building
```

Run in the mode you want:

## Documentation

`docs/reference.md` describes every feature in detail, from the original project. The Guide inside the page explains each control.
