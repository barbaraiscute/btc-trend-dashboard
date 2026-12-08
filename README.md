# Trend Desk · BTC trend dashboard

A rules-based crypto trend dashboard for Hyperliquid perpetuals. It runs entirely in the
browser using public market data: no server, no account, no API keys, no AI at runtime.

**Live site:** https://barbaraiscute.github.io/btc-trend-dashboard/

> Research tool, not financial advice. It never places trades; it shows a target position
> and a suggested stop, and you place orders yourself.

## Pages

| Page | What it shows |
|---|---|
| [8h Strategy](index.html) (home) | Target position for BTC or ETH from a 12-vote trend ensemble on 8h candles, volatility-scaled size, suggested stop with an estimated liquidation map, open interest reference, backtest summary |
| [Liquidations](liquidation.html) | Full-size estimated liquidation heatmap built from 30 days of hourly open interest |
| [4h Bias](bias-4h.html) | Earlier 4h trend + funding bias indicator with its own backtest |
| [Intraday Test](intraday.html) | Backtest of 20x intraday scalping on 5-minute data (kept as evidence of why it fails) |

The full rulebook, test results and known weaknesses are in [docs/STRATEGY.md](docs/STRATEGY.md).

## How it works

- Each page is a self-contained HTML file. On load, the browser fetches public data directly from:
  - **Hyperliquid** `api.hyperliquid.xyz/info`: candles, funding, mid prices, open interest
  - **Binance futures** `fapi.binance.com`: open interest history (liquidation map)
- Charts use [Lightweight Charts](https://github.com/tradingview/lightweight-charts) v4.2.0 from unpkg.
- The 8h Strategy page refreshes itself every 5 minutes. Check it after each 8h close
  (00:00, 08:00, 16:00 UTC).
- `indicator.js` holds the 4h bias logic used by `bias-4h.html`.

## Use on your phone

Open the live site link and add it to your home screen:

- **iPhone (Safari):** Share → *Add to Home Screen*
- **Android (Chrome):** ⋮ menu → *Add to Home screen*

## Run locally

Open `index.html` in any modern browser. No build step or install is needed.
To serve it instead: `ruby -run -e httpd . -p 8000` (or any static file server), then visit
http://localhost:8000.

## Project layout

```
index.html         8h strategy dashboard (home page)
liquidation.html   estimated liquidation heatmap
bias-4h.html       4h bias indicator
intraday.html      intraday leverage backtest
indicator.js       4h bias logic (used by bias-4h.html)
docs/STRATEGY.md   rulebook, evidence and limitations
```

## Deployment

Hosted on GitHub Pages from the `main` branch root. Every push to `main` republishes the site
within a minute or two.

## Disclaimer

For education and research only. Past backtest results do not predict future returns.
Leveraged perpetual futures can lose more than you expect, quickly. Nothing here is investment advice.
