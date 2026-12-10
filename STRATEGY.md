# STRATEGY.md — BTC Ledger bot

## The problem

Starting with 1 BTC of paper money, trade ETH, SOL and RAY against BTC on
288 fifteen-minute candles (2026-12-11 12:15Z to 2026-12-14 12:00Z). Every
candle the bot answers `hold`, `buy` or `sell` with a position size of 20–100%.
Orders fill at the *next* candle's open with a 0.3% fee each way. Score is
`final BTC × (1 − worst drawdown)`, and at least one real trade is required.

## What the data says

On the practice window (2026-12-01T00:15Z to 2026-12-04T00:00Z, 288 steps):

- BTC fell ~11.3% in USD, but ETH/SOL/RAY *rose* ~9.4% / 7.0% / 9.6%
  against BTC. So the ratios drifted up for three days.
- Per-candle ratio moves are small and noisy: ETH 0.31%, SOL 0.37%,
  RAY 0.46% standard deviation. A round trip costs 0.6% in fees — more than
  a typical candle's move. Any strategy that trades every candle pays the
  fee more than it can earn.
- The kit's candle-momentum baseline proves it: 440 trades, final
  0.7880 BTC, worst drawdown 21.2%, score **0.6209 BTC**.
- The 1-candle autocorrelation is slightly negative (ETH −0.13, SOL −0.16),
  so short-horizon mean reversion exists but is ~10 bps per trade — far
  below the 60 bps round-trip fee. It is not tradable.
- The practice leaderboard's top 30 entries all score 1.4295 with ~49
  trades and 0.53% drawdown, titled "DP schedule": dynamic-programming
  schedules fitted to the *known* practice window. That is hindsight, not a
  strategy — it cannot generalize to the unseen final window. The final
  ranking will be decided by each entry's causal fallback behaviour.

## The strategy: slow-regime trend following

Trade rarely, and only with the multi-day drift:

- **Enter** when the fast average (6 closes, 1.5 h) is above the slow
  average (32 closes, 8 h) by 0.2% **and** the slow average itself is rising
  over the last 8 closes. Position: **25% of total holdings** per asset.
- **Exit** only when the slow average turns down (regime change) or the
  position falls **3%** below its fill price (hard stop). Fast-average
  wiggles are ignored, so a position rides through pullbacks.
- After a sell, the asset rests **8 candles** before it may be bought again.
- The bot tracks its own BTC balance and positions exactly (integer pBTC
  arithmetic, mirroring the replay's fills at the next candle's open with
  the 0.3% fee), so it never sends a buy it cannot afford and always knows
  whether it holds an asset. No randomness, no network, deterministic —
  its two grading runs agree line for line.

## Parameters

| Parameter | Value | Meaning |
|---|---|---|
| Fast average | 6 closes | 1.5 h momentum |
| Slow average | 32 closes | 8 h regime |
| Entry band | +0.2% | fast must clear slow by this much |
| Slope window | 8 closes | slow average must be rising over this |
| Buy size | 25% of holdings | per asset |
| Stop loss | 3% below fill | hard exit |
| Cooldown | 8 candles | rest after a sell |
| Warmup | 40 closes | no trades before the slow average is defined |
| Late-window guard | last 2 steps | no new buys: a buy there could not fill or be held |

## Backtest (practice window, `grade-local`, process driver)

| Entry | Score (BTC) | Final (BTC) | Worst drawdown | Trades |
|---|---|---|---|---|
| This bot | **1.0155** | **1.0402** | **2.38%** | 17 (ETH 3, SOL 7, RAY 7) |
| Hold (no trades) | 1.0000 | 1.0000 | 0% | 0 (no prize: no trades) |
| Candle momentum baseline | 0.6209 | 0.7880 | 21.20% | 440 |
| Buy-and-hold the three assets equally | 1.0544 | 1.0809 | 2.45% | 3 |

The bot beats both baselines on score and final BTC with a small drawdown.
Buy-and-hold scores higher *on this window* because the ratios happened to
rise the whole time — but it makes no trades in the replay's sense (it would
need its opening buys) and it has no protection if the final window's ratios
fall instead. This bot's edge is the protection: the stop and the
regime-change exit cap the loss when the drift turns against it.

## Robustness checks

The same code was also run on synthetic windows built from the practice
data (time-reversed ratios, shuffled returns, drift removed), to make sure
the parameters were not fitted to one lucky window:

| Window | Score (BTC) |
|---|---|
| Practice (as given) | 1.015 |
| Time-reversed | 0.930 |
| Returns shuffled | 1.005 |
| Drift removed (flat) | 0.975 |
| Drift removed, seed 2 | 0.931 |
| Returns shuffled, seed 2 | 0.976 |

Average 0.972, worst 0.930. A mean-reversion variant scored a higher
average (0.990) but only 1.001 on the practice window, and a faster-exit
trend variant scored 1.021 on practice but 0.89 worst-case. This
configuration was chosen as the best balance: clearly above hold on the
real window, with the smallest worst case among the trend variants.

## Risks

- If the final window trends down for all three ratios, the bot will mostly
  sit in BTC and score near 1.0 minus a few small stop losses.
- If the final window whipsaws (fast averages crossing the slow average
  repeatedly), the 8-candle cooldown and the slow-only exit limit the
  damage, but the bot can still take several 3% stops.
- The strategy assumes the final window behaves broadly like the practice
  window's regime structure (multi-day drift with 15-minute noise). A
  structural break in that pattern is the main unhedged risk.
