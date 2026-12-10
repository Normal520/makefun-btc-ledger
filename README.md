# makefun-btc-ledger

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Normal520/makefun-btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Normal520/makefun-btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A slow-regime trend bot for make.fun's BTC Ledger bounty. It trades ETH, SOL and RAY against BTC on 15-minute candles, entering only when the fast average (6 closes) is above the slow average (32 closes) while the slow average itself is rising, sizing 25% of holdings per asset, and exiting only on a slow-average regime turn or a 3% stop — because at 0.3% fees per side, the 15-minute candles are mostly noise and frequent trading is a guaranteed loss. See [STRATEGY.md](STRATEGY.md) for the full reasoning and backtest numbers.

## Run it

```sh
node main.ts
```

Feed it one JSON candle per line on stdin (`{"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}` with prices as integer pBTC strings); it prints exactly one decision line per line: `{"action":"hold"}` or `{"action":"buy","pct":25}` or `{"action":"sell","pct":100}`. Node 22.18 or later, no dependencies, no network, deterministic.

---

<sub>Entered on [make.fun](https://make.fun/?ref=02p3hej7&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
