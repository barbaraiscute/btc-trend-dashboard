# BTC Trend Ensemble (8h): rulebook

A rules-based way to trade BTC perpetuals on Hyperliquid. It came out of a test of 264 rule
variants across daily, 8-hour and 4-hour candles. This is research, not financial advice.

## Rules

Check once every 8 hours, after each 8h candle closes (00:00, 08:00, 16:00 UTC).

1. **12 trend votes**, each +1 (long) or −1 (short), on 8h closes:
   - Momentum: is price higher than it was 10, 20, 30, 60, 90, 120, 180 days ago? (7 votes)
   - Moving average: is price above its 20, 50, 100, 150, 200-day average? (5 votes)
2. **Signal** = average of the 12 votes (−1 … +1). If negative, halve it (shorts at half size).
3. **Size**: target exposure = signal × min(3, target volatility ÷ BTC's 30-day volatility).
   - Target volatility: 30% (low), **50% (medium, default)**, 80% (high).
   - Exposure is position value ÷ account equity: −0.34 means short BTC worth 34% of the account.
4. **Trade** the difference between the current and target position.

Use cross margin and keep the account's actual leverage at the target exposure (≤ 3×), so
there is no liquidation price anywhere near the market.

Live calculator: `index.html` (pulls Hyperliquid 8h candles, shows the votes and target size).

## Evidence (Binance BTCUSDT perp, Sep 2019 – Dec 2026)

Costs: 0.045% taker fee + 0.02% slippage on every change, actual 8h funding paid or received.

Out-of-sample period 2021 – 2026:

| Version | Yearly return | Sharpe | Worst drawdown | Worst year |
|---|---|---|---|---|
| Buy & hold | 9% | 0.43 | −77% | −64% (2022) |
| Ensemble 1× fixed | 23% | 0.77 | −39% | −8% |
| Ensemble 2× fixed | 34% | n/a | −68% | −19% |
| Ensemble 5× fixed | −14% | n/a | −99% | −92% |
| **Vol target 50%** | **30%** | **0.94** | **−33%** | **−10%** |
| Vol target 80% | 45% | 0.94 | −48% | −20% |

Why this version:
- **No tuning.** The 12 lookbacks are standard values fixed in advance, so the result isn't fitted
  to this data. Picking the "best" single rule each year from past data (walk-forward) did no better
  (24% a year).
- **It works on every timeframe.** The same ensemble returned 18–23% a year on 1d, 8h and 4h,
  so it isn't an artefact of one timeframe.
- **Leverage has a ceiling.** Growth peaks around 2–3×; past that, losses compound faster than gains.
  5× lost money over the period, 10× went to zero. The worst single 8h drop was −29.7% (March 2020).
- **Volatility targeting** gave the best return for the risk: smaller positions in wild markets,
  larger ones in calm trends.

## Other coins (tested Jun 2021 – Dec 2026)

Same rules, 50% vol target, Binance perp data, Hyperliquid fees, slippage 0.02% (BTC/ETH),
0.05% (SOL/XRP/NEAR), 0.10% (thinner coins). Each coin gets an equal share of the money.

| Portfolio | Sharpe | Yearly return | Worst drawdown | Worst year |
|---|---|---|---|---|
| **BTC only** | **1.00** | 30% | −33% | −10% |
| **BTC + ETH (50/50)** | 0.95 | 25% | −27% | −4% |
| BTC + ETH + SOL | 1.12 | 29% | −25% | −1% |
| BTC + ETH + BNB (top 3 in 2021) | 0.89 | 22% | −31% | −3% |
| BTC, ETH, SOL, XRP, NEAR | 1.03 | 22% | −26% | −8% |
| All 15 coins | 0.62 | 11% | −24% | −13% |

Per coin, the strategy beat holding on 13 of 15 (most altcoins lost 20–50% a year held), but it
**lost money on 6**: XRP, LTC, LINK, BCH, ATOM, DOT. Strategy returns across coins are less
correlated (0.34) than prices (0.61), which is why combining smooths the ride.

Conclusion:
- **BTC alone is the core.** It had the best return for the risk among choices made without hindsight.
- **BTC + ETH** gives a smoother ride (worst year −4% instead of −10%) for about the same
  return per unit of risk. A reasonable option if steadier results matter more than the last few percent.
- **Don't add altcoins.** A third coin hurt in 10 of 13 cases. SOL helped, but picking it relies on
  knowing it did well. Most altcoins also trade under $10M a day on Hyperliquid.
- Survivorship bias: coins that collapsed (e.g. LUNA, FTT) aren't in the test, so altcoin results
  are, if anything, flattering.

To run BTC + ETH, split the money in half and use the page's coin selector for each half.

## Open interest as a 13th vote (tested, not added)

Data: Binance's public archive (data.binance.vision, BTCUSDT "metrics"), the same source TradingView
shows for BINANCE:BTCUSDT.P_OI. One reading per 8h close, Sep 2020 – Dec 2026. Rules were fixed before testing:
- **A (confirm):** if OI rose over the lookback, vote with the price move over the same period; if it fell, abstain.
- **C (deleverage):** same, but falling OI votes against the price move.

BTC, 50% vol target, 2021 – Dec 2026:

| Version | Sharpe | Yearly return | Worst drawdown |
|---|---|---|---|
| 12 votes (current) | 0.97 | 29.6% | −33% |
| + A, 30 days | 1.02 | 30.6% | −32% |
| + C, 30 days | 0.99 | 28.7% | −32% |
| + A or C, 60 days | 1.01 | 29–30% | −30 to −31% |
| + A or C, 10 days | 0.92–0.94 | 26–27% | −32 to −33% |

The OI vote changed the position's direction on only 3% of bars. The best version added about one
percentage point a year, the 10-day versions lost about the same, and a Sharpe difference of 0.05 over
six years is well within luck. **Not worth the extra moving part, so it stays out.**

### Open interest as a crowding filter (tested, not added)

Rule fixed before testing: when short, and over 30 days OI rose more than 10% while price fell
("crowded shorts", squeeze risk), halve the short.

| Version | Sharpe | Yearly return | Profit from the short side |
|---|---|---|---|
| Current strategy | 0.97 | 29.6% | +31% |
| Halve crowded shorts | 0.90 | 26.1% | +11% |

It was worse in both halves of the period (2021–23 and 2024–26). Across 18 variants (10/30/60-day
lookbacks, 5/10/20% OI thresholds, halve or close), **none beat the current strategy**. The mirror rule
for crowded longs improved 5 of 18 variants by small amounts, and only 1 in both halves; applied to
both sides, 2 of 18.

Takeaway: in BTC, rising OI during a fall meant new shorts were *right* more often than they were squeezed.
The squeeze stories are memorable, but on average crowding was a sign of trend strength, not a reason to
step aside. Right now (OI +16% vs price −38% over 30 days) that is not a reason to cut the short.

## What did not work
- 20× intraday scalping with small targets: wiped out in every version (see `intraday.html`).
- Short-term momentum (RSI/MACD) on 4h: caused most of the losses in the first 4h indicator.
- Donchian breakouts and fast moving-average crossovers: weak or negative out of sample.

## Known weaknesses
- Sideways markets bleed slowly (2025: about −8%).
- It enters late and exits late: it gives back part of each trend at the turn.
- Fills, slippage and funding in live trading will differ from the backtest.
- Seven years is one sample of BTC's history; the future can differ.
