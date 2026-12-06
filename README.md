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

You need Node.js 22.13 or later on the 22 line, or 23.4 or later (the current LTS is best).

```powershell
git clone https://github.com/RitizSapkota/LiquidityMapperFast-Ryuu.git
cd LiquidityMapperFast-Ryuu
npm install
npm run dev:client   # the page alone, reading the exchanges from your browser: http://localhost:5173
npm run dev          # builds, then starts the local server (it keeps a week of history once it runs): http://127.0.0.1:8787
npm run live         # starts the built server again, without building
```

`npm test` runs the tests and `npm run build:site` builds the static site into `dist/`.

## Documentation

`docs/reference.md` describes every feature in detail, from the original project. The Guide inside the page explains each control.
