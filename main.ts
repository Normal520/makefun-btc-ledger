// BTC Ledger bot: slow-regime trend following with a hard stop.
//
// Idea: the 15-minute ratio candles are mostly noise (about 0.3-0.5% per
// candle) around a multi-day drift, and a 0.3% fee each way makes frequent
// trading a guaranteed loss (the kit's candle-momentum baseline churns 440
// trades and finishes at 0.62 BTC). So this bot trades rarely and only with
// the slow trend:
//   - Enter when the fast average (6 closes, 1.5 h) is above the slow average
//     (32 closes, 8 h) by 0.2% AND the slow average itself is rising over the
//     last 8 closes. Position: 25% of total holdings per asset.
//   - Exit only when the slow average turns down (regime change) or the
//     position falls 3% below its fill price. Fast-average wiggles are
//     ignored, so a position is held through pullbacks.
//   - After a sell, the asset rests 8 candles before it may be bought again.
//   - No new position is opened in the final two steps: a buy there could
//     not fill (last step) or could not be held (second-to-last).
//   - The bot tracks its own BTC balance and positions exactly (integer
//     pBTC arithmetic, mirroring the replay's fills at the next candle's
//     open with the 0.3% fee), so it never sends a buy it cannot afford and
//     always knows whether it holds an asset.
//
// Practice window (2026-12-01T00:15Z to 2026-12-04T00:00Z, grade-local):
// score 1.0155 BTC, final 1.0402 BTC, worst drawdown 2.38%, 17 trades.
// Baselines on the same window: hold 1.0000 BTC / 0 trades (no prize),
// candle momentum 0.6209 BTC / 440 trades / 21.2% drawdown.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle per line on stdin,
// exactly one decision line back per line, nothing else on either stream.
//   In:  {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//   Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}  (N whole, 20..100)
// Prices are decimal integer strings in pBTC (10^-12 BTC) per whole unit.
// Run: node main.ts (Node 22, no dependencies, no network, deterministic).

const STEP_MS = 15 * 60_000;
const TOTAL_STEPS = 288; // the final window is 288 fifteen-minute steps, per the rules
const FAST = 6;
const SLOW = 32;
const BUY_PCT = 25;
const STOP = 0.03;
const COOLDOWN = 8;
const EPS = 0.002;
const SLOPE_N = 8;
const EXIT_SLOPE_N = 8;
const PBTC = 10n ** 12n;
const START_PBTC = PBTC;
const HOLD = '{"action":"hold"}\n';

/** Integer helpers mirroring the replay: value(q, p) = floor(q * p / 10^12); fee 0.3%. */
const value = (q: bigint, p: bigint): bigint => (q * p) / PBTC;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

interface Pending {
  side: 'buy' | 'sell';
  t: number;
  amount: bigint;
}

interface AssetView {
  closes: number[];
  held: boolean;
  pending: Pending | null;
  entry: bigint | null;
  coolUntil: number;
}

const views = new Map<string, AssetView>();
const qtyEst = new Map<string, bigint>();
const latest = new Map<string, bigint>();
let btcEst = START_PBTC;
let lastT: number | null = null;
let stepIndex = -1;

function viewOf(asset: string): AssetView {
  let v = views.get(asset);
  if (v === undefined) {
    v = { closes: [], held: false, pending: null, entry: null, coolUntil: -1 };
    views.set(asset, v);
    qtyEst.set(asset, 0n);
  }
  return v;
}

/** Total holdings as the bot estimates them: BTC plus positions at latest closes. */
function equityEst(): bigint {
  let e = btcEst;
  for (const [a, q] of qtyEst) {
    if (q > 0n) e += value(q, latest.get(a)!);
  }
  return e;
}

function mean(hist: number[], n: number): number {
  let s = 0;
  for (let i = hist.length - n; i < hist.length; i++) s += hist[i];
  return s / n;
}

/**
 * One decision for one candle line. A pending order filled at this candle's
 * open exactly when this line closes one step after the line it was decided
 * on; otherwise that order was rejected and the position is unchanged.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return { action: 'hold' };
  }
  if (c === null || typeof c !== 'object') return { action: 'hold' };
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return { action: 'hold' };
  }
  const tNum = t as number;
  if (lastT === null || tNum !== lastT) {
    stepIndex += 1;
    lastT = tNum;
  }
  const k = stepIndex;
  const o = BigInt(open as string);
  const cl = BigInt(close as string);
  const v = viewOf(asset as string);

  // Settle the order decided on this asset's previous line.
  const p = v.pending;
  if (p !== null) {
    if (tNum === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const q = (afterFee(p.amount) * PBTC) / o;
        if (q > 0n) {
          btcEst -= p.amount;
          qtyEst.set(asset as string, qtyEst.get(asset as string)! + q);
          v.held = true;
          v.entry = o;
        } else {
          v.held = false;
        }
      } else {
        const gross = value(p.amount, o);
        btcEst += afterFee(gross);
        qtyEst.set(asset as string, qtyEst.get(asset as string)! - p.amount);
        v.held = false;
        v.entry = null;
      }
    }
    v.pending = null;
  }

  latest.set(asset as string, cl);
  const hist = v.closes;
  hist.push(Number(cl));
  if (v.pending !== null) return { action: 'hold' };
  if (hist.length < SLOW + Math.max(SLOPE_N, EXIT_SLOPE_N)) return { action: 'hold' };

  // Final two steps: a buy decided here could not fill (last step) or could
  // not be held (second-to-last, it would fill and be closed at once after
  // fees), so never open a new position this late. Held positions still get
  // their normal exit check below.
  if (k >= TOTAL_STEPS - 2 && !v.held) return { action: 'hold' };

  const fastMa = mean(hist, FAST);
  const slowMa = mean(hist, SLOW);
  const slowPrev = mean(hist.slice(0, hist.length - SLOPE_N), SLOW);
  const slowRising = slowMa > slowPrev;
  const slowExitPrev = mean(hist.slice(0, hist.length - EXIT_SLOPE_N), SLOW);
  const slowFalling = slowMa < slowExitPrev;

  if (v.held) {
    const stopHit = v.entry !== null && Number(cl) < Number(v.entry) * (1 - STOP);
    if (slowFalling || stopHit) {
      const q = qtyEst.get(asset as string)!;
      if (q <= 0n) {
        v.held = false;
        return { action: 'hold' };
      }
      v.pending = { side: 'sell', t: tNum, amount: q };
      v.coolUntil = k + COOLDOWN;
      return { action: 'sell', pct: 100 };
    }
    return { action: 'hold' };
  }

  if (k < v.coolUntil) return { action: 'hold' };
  if (fastMa > slowMa * (1 + EPS) && slowRising) {
    const e = equityEst();
    let reserved = 0n;
    for (const w of views.values()) {
      if (w.pending !== null && w.pending.side === 'buy') reserved += w.pending.amount;
    }
    const spend = (e * BigInt(BUY_PCT)) / 100n;
    if (spend > 0n && spend <= btcEst - reserved) {
      v.pending = { side: 'buy', t: tNum, amount: spend };
      return { action: 'buy', pct: BUY_PCT };
    }
  }
  return { action: 'hold' };
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8; each is
 * answered before the next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  const out = `${JSON.stringify(decide(line))}\n`;
  if (!process.stdout.write(out)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
