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

## Epic 1 (approved 2026-12-10, built, waiting for the owner's review before publishing)

Spec: `docs/RYUU_TERMINAL_SPEC.md` (copy of Gemini's `ai_studio_code (1).txt`).

- [x] 1. **3-day and weekly candles** (`3d`, `1w`, keys 8 and 9). Built in UTC from daily candles on Binance's grid (3d from 2026-12-07 style starts, weeks from Monday 00:00 UTC; `src/shared/series.ts` `barStart`, used everywhere a bar start is worked out). Read only when chosen, not ahead. Office switch **Long candles** (`flag_longtf`). Test: `tests/ryuu-long-candles.test.mts`.
- [ ] 1b. **Monthly (1M) candles: not built yet.** The chart assumes every bar is the same length (`bar += tfMs` in about 30 places); calendar months are 28-31 days. It needs variable-length bar support across the chart, footprint, delta and VWAP code. Proposed as its own step.
- [x] 2. **Yearly volume profile**: new period **Years** in Volume profile settings (lines and bar profiles), POC/VAH/VAL per calendar year in the chosen zone, from hourly candles (an estimate marked ≈, like months), at most 2 years. Test: `tests/ryuu-yearly-profile.test.mts`.
- [x] 2b. **600-day anchored VWAP check** (multi-page REST, live run 2026-12-10, `scripts/vwap-reach.mts`): Binance, Binance spot, Bybit, OKX, Coinbase all reach 400 days of hourly and 600 days of daily candles. No truncation; nothing to fix (reach is 10 years).
- [x] 3. **Exchange health**: PC: a dot on each exchange in the Mix menu (Live green / Catching up amber / Stale orange / Blocked red) with a tooltip. Phone and iPad (touch): a compact pill `● 7/7` in the bar that opens a per-exchange list on tap; on narrow phones it stands in for the plain connection dot. Office switch **Venue health dots** (`flag_vhealth`). Test: `tests/ryuu-align-health.test.mts`.
- [x] 4. **Prices: Raw | USD-aligned** (Mix menu, kept per browser). Converts each exchange's quote (USDT, USDC, USD) into the chart market's quote, so the chart market never moves. Rates every minute from three free sources (Coinbase USDT-USD, Kraken USDT/USD + USDC/USD, Binance USDC/USDT; browser-readable), median-of-3 with any source >2% off the median dropped, needs 2 good sources; older than 5 min = falls back to raw prices with an amber note "Rates unavailable: showing raw prices". Office switch **USD-aligned prices** (`flag_palign`). Test: `tests/ryuu-align-health.test.mts`.
- [x] 5. Office switches (3 new rows in Office > Flags), typecheck clean, tests, build, local check at phone (375), iPad (768) and PC (1440).

Side effects handled: the zoomed-out price line, the volume strip and the price-history service keep their timeframes up to a day and their own week grid (`BASE_TIMEFRAMES`, `epochGrid`); 3d/1w are chart candles only. New words translated in all 11 language packs.

Not publishable until the owner says go.

Already done upstream (not rebuilt): gap resync, settings backup, rolling and anchored VWAPs, scripting, WASM kernels.
