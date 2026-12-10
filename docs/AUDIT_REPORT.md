# Terminal audit against the Gemini upgrade spec (2026-12-10)

Phase 0 of `F:\Ryuu Capital\Senior product strategist\ai_studio_code.txt`, terminal only. Nothing in `src/` was changed.

## What the terminal already is

- Browser client, no framework (`src/app/`). WebGL2 heatmap with a 2D-canvas fallback, a raster worker, and Rust/WASM kernels (`crates/hlm-kernels`, built into `src/app/wasm/`).
- About 20 venue adapters (`src/adapters/`), with pure normalisation and depth sessions.
- Optional local Node server with SQLite history (`src/server/`, `/api/v2/*`). Ryuu members use the browser build served by Cloudflare Pages, so the server path is upstream's, not ours.
- Built from Karl's MIT LiquidityMapperFast. The Plus build (`vite.plus.config.mts`) stays off for data (`VITE_RYUU_PLUS_DATA=false`). No LM Plus code is to be copied.

## Spec items that already exist (do not rebuild)

| Spec item | Where it already is |
| --- | --- |
| Sequence-gap detection and REST resync (Epic 1.1) | Binance, Bybit, Kraken, Bitfinex, BitMEX, Crypto.com, Phemex adapters and `public-depth-session.mts`; `npm run smoke:binance:*:gap` tests it |
| Rust to WASM core (Epic 7.2) | `crates/hlm-kernels` (heatmap raster, level grouping) |
| Rolling VWAPs 1/7/30/90/180/365 days and anchored VWAPs (Epic 1.3) | `src/app/vwap/`, `src/app/anchors/` |
| Volume profile by day/week/month/sessions, POC and value area (Epic 1.3) | `src/app/traded/`, `src/app/tpo/` (Market Profile) |
| Settings export/import (Epic 1.3) | `src/app/backup.ts` (settings, layouts, scripts, drawings, themes) |
| Scripting sandbox (Epic 8.1) | `src/app/script/lang/`: own interpreter, step limits, no `eval` |
| Alerts to Telegram, Discord, ntfy (Epic 6.1, partly) | `src/app/notify/`, sent by the open tab |
| Absorption detection (Epic 3.2, partly) | `src/app/absorption.ts`, `src/shared/absorption*.ts` |
| Order-flow signals, CVD, footprint, tape, replay | `src/app/cvd/`, `footprint/`, `trades/`, `replay/`; Order-flow signals indicator (2026-12-09) |
| Screener (Epic 5, partly) | `/screener` page (site), not inside the terminal |
| Hyperliquid cohorts (Epic 2, partly) | Cohorts page and the Clean Chart's cohort layers (Hyperliquid open data) |

## Epic 1 gaps found

| Item | State |
| --- | --- |
| Per-venue health badge (OK / Resyncing / Stale / Blocked) | Statuses exist as words (`venue-notice.ts` sorts them into error or not); there is no clear per-venue badge |
| Clock-skew correction across venues | Not present. Low value for a heatmap at 1-second paint; skip unless a problem shows up |
| USDT / USDC / USD price alignment | Not present. Coinbase USD and Binance USDT walls are drawn at raw price |
| 3D, 1W, 1M candles | Missing: timeframes stop at `1d` (`src/shared/series.ts`) |
| Yearly volume profile | Missing: profile periods are day, week, month, sessions |
| Anchored VWAP up to 600 days back | Needs a check: anchored VWAP stitches finer and coarser candles; the longest reach is not yet measured |
| Plugin SDK that loads outside code | Not present; recommended not to build (see the plan) |

## Clashes with standing rules

See `PROGRESS.md` "Rules check". In short: paid data slots, the macro box feeds, the InSilico port, copying Marmot Mod's or HyperTracker's design, the trade-execution module, the Docker/ClickHouse stack, and "zero-signup must stay" all need changing or dropping for Ryuu.
