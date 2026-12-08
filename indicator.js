// BTC 4h bias indicator: data loading, indicator math, scoring and backtest.
// Plain script (no modules) so the page also works when opened as a local file.
// Everything is attached to window.BTCIndicator so a trading platform can reuse it.
(function () {
  'use strict';

  const HL = 'https://api.hyperliquid.xyz/info';
  const BINANCE_FUT = 'https://fapi.binance.com';

  // ---------- Settings ----------
  const DEFAULTS = {
    coin: 'BTC',              // Hyperliquid perp
    threshold: 30,            // enter a long/short bias when the score goes beyond ±threshold
    exitThreshold: 10,        // ...and only drop it when the score crosses back past ±exitThreshold
    smoothing: 6,             // EMA of the score over 6 candles (one day) to filter noise
    feePerSide: 0.00045,      // 0.045% Hyperliquid base taker fee
    slippage: 0.0002,         // 0.02% per fill
    // Momentum (RSI/MACD) is still calculated and shown, but weighted 0: on the 4h
    // chart it flipped the score back and forth and caused most of the losing trades.
    weights: { trend: 0.70, momentum: 0, funding: 0.30 },
    // Hyperliquid pays funding every hour. 0.00125%/h (= 0.01% per 8h) is the
    // neutral baseline; 0.005%/h above it counts as fully "crowded".
    normalFunding: 0.0000125,
    fundingScale: 0.00005,
    fundingWindow: 24,        // average the last 24 hourly prints
  };

  // ---------- Data ----------
  async function hl(body) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(HL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (res.status === 429 && attempt < 8) { await new Promise((r) => setTimeout(r, 3000 * (attempt + 1))); continue; }
      if (!res.ok) throw new Error(`Hyperliquid ${body.type}: HTTP ${res.status}`);
      return res.json();
    }
  }

  // 4h candles. Hyperliquid returns at most the 5000 most recent (~2.3 years).
  async function fetchCandles(coin) {
    const now = Date.now();
    const rows = await hl({ type: 'candleSnapshot', req: { coin, interval: '4h', startTime: now - 5000 * 4 * 3600e3, endTime: now } });
    // Drop the candle that is still forming: signals use closed bars only.
    return rows
      .filter((k) => k.T < now)
      .map((k) => ({
        openTime: k.t, closeTime: k.T,
        time: Math.floor(k.t / 1000),
        open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v,
      }));
  }

  // Hourly funding history, 500 prints per request, paging forwards.
  async function fetchFunding(coin, startTime, onProgress) {
    let start = startTime;
    let out = [];
    const total = Math.max(1, (Date.now() - startTime) / 3600e3);
    for (;;) {
      const batch = await hl({ type: 'fundingHistory', coin, startTime: start });
      out = out.concat(batch.map((f) => ({ time: f.time, rate: +f.fundingRate })));
      if (onProgress) onProgress(Math.min(1, out.length / total));
      if (batch.length < 500) break;
      start = batch[batch.length - 1].time + 1;
    }
    return out;
  }

  // Current Hyperliquid market state: open interest, funding, mark price.
  async function fetchMarket(coin) {
    const [meta, ctxs] = await hl({ type: 'metaAndAssetCtxs' });
    const idx = meta.universe.findIndex((u) => u.name === coin);
    const c = ctxs[idx];
    return { openInterest: +c.openInterest, funding: +c.funding, markPx: +c.markPx, dayVolume: +c.dayNtlVlm };
  }

  // Hyperliquid has no open-interest history, so 24h OI change comes from
  // Binance (the largest BTC perp market) as market-wide context. Not in the score.
  async function fetchOpenInterest() {
    const res = await fetch(`${BINANCE_FUT}/futures/data/openInterestHist?symbol=BTCUSDT&period=4h&limit=200`);
    if (!res.ok) throw new Error(`Binance open interest: HTTP ${res.status}`);
    const rows = await res.json();
    return rows.map((r) => ({ time: r.timestamp, oi: +r.sumOpenInterest }));
  }

  // ---------- Indicator math ----------
  function ema(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    const k = 2 / (period + 1);
    let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
    out[period - 1] = prev;
    for (let i = period; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  // Wilder's RSI.
  function rsi(closes, period = 14) {
    const out = new Array(closes.length).fill(null);
    let gain = 0, loss = 0;
    for (let i = 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      const g = Math.max(d, 0), l = Math.max(-d, 0);
      if (i <= period) {
        gain += g; loss += l;
        if (i === period) { gain /= period; loss /= period; out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss); }
      } else {
        gain = (gain * (period - 1) + g) / period;
        loss = (loss * (period - 1) + l) / period;
        out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
      }
    }
    return out;
  }

  function macd(closes, fast = 12, slow = 26, signal = 9) {
    const f = ema(closes, fast), s = ema(closes, slow);
    const line = closes.map((_, i) => (f[i] != null && s[i] != null ? f[i] - s[i] : null));
    const first = line.findIndex((v) => v != null);
    const sig = new Array(closes.length).fill(null);
    if (first >= 0) {
      const e = ema(line.slice(first), signal);
      e.forEach((v, j) => (sig[first + j] = v));
    }
    const hist = line.map((v, i) => (v != null && sig[i] != null ? v - sig[i] : null));
    return { line, signal: sig, hist };
  }

  // Wilder's ATR.
  function atr(c, period = 14) {
    const out = new Array(c.length).fill(null);
    let prev = null, sum = 0;
    for (let i = 1; i < c.length; i++) {
      const tr = Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
      if (i <= period) { sum += tr; if (i === period) { prev = sum / period; out[i] = prev; } }
      else { prev = (prev * (period - 1) + tr) / period; out[i] = prev; }
    }
    return out;
  }

  const clip = (x, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x));
  const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);

  // ---------- Scoring ----------
  // Each component is in [-1, +1]; the score is a weighted sum scaled to [-100, +100].
  function computeScores(candles, funding, opts = DEFAULTS) {
    const closes = candles.map((c) => c.close);
    const e50 = ema(closes, 50), e200 = ema(closes, 200);
    const r = rsi(closes, 14);
    const m = macd(closes);
    const a = atr(candles, 14);

    // Average of the last 24 hourly funding prints known at each bar's close.
    let fi = -1;
    const fundingAt = candles.map((c) => {
      while (fi + 1 < funding.length && funding[fi + 1].time <= c.closeTime) fi++;
      if (fi < 0) return null;
      const win = funding.slice(Math.max(0, fi - opts.fundingWindow + 1), fi + 1);
      return win.reduce((s, f) => s + f.rate, 0) / win.length;
    });

    const w = opts.weights;
    const k = 2 / (Math.max(1, opts.smoothing) + 1);
    let smoothed = null;
    return candles.map((c, i) => {
      if (e200[i] == null || r[i] == null || m.hist[i] == null || a[i] == null || fundingAt[i] == null) {
        return { time: c.time, score: null };
      }
      const trend = (sign(c.close - e50[i]) + sign(c.close - e200[i]) + sign(e50[i] - e200[i])) / 3;
      const momentum = (clip((r[i] - 50) / 20) + clip(m.hist[i] / (0.25 * a[i]))) / 2;
      // Contrarian: crowded longs (high funding) count against a long bias.
      const fund = -clip((fundingAt[i] - opts.normalFunding) / opts.fundingScale);
      const rawScore = 100 * (w.trend * trend + w.momentum * momentum + w.funding * fund);
      smoothed = smoothed == null ? rawScore : rawScore * k + smoothed * (1 - k);
      return {
        time: c.time, score: smoothed, rawScore,
        parts: { trend, momentum, funding: fund },
        raw: { close: c.close, ema50: e50[i], ema200: e200[i], rsi: r[i], macdHist: m.hist[i], atr: a[i], funding24h: fundingAt[i] },
      };
    });
  }

  // Bias per bar (+1 long, -1 short, 0 flat) with hysteresis: a bias starts when the
  // smoothed score goes beyond ±threshold and ends only when it falls back past
  // ±exitThreshold, so the signal does not flicker around the line.
  function signals(scores, opts = DEFAULTS) {
    const T = opts.threshold, X = Math.min(opts.exitThreshold, T);
    let p = 0;
    return scores.map((s) => {
      if (s.score == null) return 0;
      if (p > 0 && s.score < X) p = 0;
      if (p < 0 && s.score > -X) p = 0;
      if (p <= 0 && s.score > T) p = 1;
      else if (p >= 0 && s.score < -T) p = -1;
      return p;
    });
  }

  // ---------- Backtest ----------
  // Signal on a bar's close -> position held over the NEXT bar (no look-ahead).
  // Costs: fee + slippage on every change of position; perp funding paid/received while held.
  function backtest(candles, scores, funding, opts = DEFAULTS) {
    const cost = opts.feePerSide + opts.slippage;
    const n = candles.length;
    const equity = new Array(n).fill(null);
    const hold = new Array(n).fill(null);
    let eq = 1, bh = 1, pos = 0, fi = 0;
    const trades = [];
    let open = null; // { dir, entryEq, startTime }

    const start = scores.findIndex((s) => s.score != null);
    if (start < 0) return null;
    const sig = signals(scores, opts);
    while (fi < funding.length && funding[fi].time <= candles[start].closeTime) fi++;
    equity[start] = eq; hold[start] = bh;

    for (let i = start + 1; i < n; i++) {
      const target = sig[i - 1];
      if (target !== pos) {
        eq *= 1 - cost * Math.abs(target - pos);
        if (open) { trades.push({ ...open, ret: eq / open.entryEq - 1, endTime: candles[i - 1].time }); open = null; }
        if (target !== 0) open = { dir: target, entryEq: eq, startTime: candles[i - 1].time };
        pos = target;
      }
      const ret = candles[i].close / candles[i - 1].close - 1;
      eq *= 1 + pos * ret;
      bh *= 1 + ret;
      while (fi < funding.length && funding[fi].time <= candles[i].closeTime) {
        eq *= 1 - pos * funding[fi].rate; // longs pay positive funding, shorts receive it
        fi++;
      }
      equity[i] = eq; hold[i] = bh;
    }
    if (open) trades.push({ ...open, ret: eq / open.entryEq - 1, endTime: candles[n - 1].time, stillOpen: true });

    return { equity, hold, trades, start, signals: sig };
  }

  function stats(series, from, to, candles) {
    const pts = [];
    for (let i = from; i <= to; i++) if (series[i] != null) pts.push(series[i]);
    if (pts.length < 2) return null;
    let peak = pts[0], dd = 0;
    for (const v of pts) { peak = Math.max(peak, v); dd = Math.max(dd, 1 - v / peak); }
    const total = pts[pts.length - 1] / pts[0] - 1;
    const years = (candles[to].closeTime - candles[from].closeTime) / (365 * 24 * 3600e3);
    return { total, cagr: years > 0 ? Math.pow(1 + total, 1 / years) - 1 : 0, maxDD: dd, years };
  }

  function tradeStats(trades, fromTime, toTime) {
    const t = trades.filter((x) => x.startTime >= fromTime && x.startTime <= toTime);
    const wins = t.filter((x) => x.ret > 0).length;
    return { count: t.length, winRate: t.length ? wins / t.length : 0, longs: t.filter((x) => x.dir > 0).length, shorts: t.filter((x) => x.dir < 0).length };
  }

  // Split into the first 70% and last 30% of history so you can see whether
  // results hold up on data you did not look at while choosing settings.
  function summarize(candles, bt, opts = DEFAULTS) {
    const split = bt.start + Math.floor((candles.length - bt.start) * 0.7);
    const last = candles.length - 1;
    const periods = [
      ['Full history', bt.start, last],
      ['First 70%', bt.start, split],
      ['Last 30% (held out)', split, last],
    ];
    return periods.map(([name, a, b]) => ({
      name,
      from: candles[a].time, to: candles[b].time,
      strategy: stats(bt.equity, a, b, candles),
      buyHold: stats(bt.hold, a, b, candles),
      trades: tradeStats(bt.trades, candles[a].time, candles[b].time),
    }));
  }

  // OI vs price over the last 24h (6 bars).
  function oiContext(oi, candles) {
    if (oi.length < 7 || candles.length < 7) return null;
    const oiChg = oi[oi.length - 1].oi / oi[oi.length - 7].oi - 1;
    const pxChg = candles[candles.length - 1].close / candles[candles.length - 7].close - 1;
    let read;
    if (oiChg > 0.01 && pxChg > 0) read = 'New longs are opening: confirms the move up';
    else if (oiChg > 0.01 && pxChg < 0) read = 'New shorts are opening: confirms the move down, squeeze risk if it reverses';
    else if (oiChg < -0.01 && pxChg > 0) read = 'Shorts are closing: the rise may be a short squeeze, with less conviction behind it';
    else if (oiChg < -0.01 && pxChg < 0) read = 'Longs are closing: the drop may be liquidations or capitulation';
    else read = 'Open interest is roughly flat';
    return { oiChg, pxChg, read, latest: oi[oi.length - 1] };
  }

  window.BTCIndicator = {
    DEFAULTS, fetchCandles, fetchFunding, fetchMarket, fetchOpenInterest,
    ema, rsi, macd, atr, computeScores, signals, backtest, summarize, oiContext,
  };
})();
