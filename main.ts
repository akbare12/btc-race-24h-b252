import { runBars } from './vendor/makefun-bars.ts';
/* Vol-Scaled True-Anchor Washout Sniper V234-24h — btc-race-24h-20261130-0200. L1 vol60 RMS x sqrt(60) dyn dip; L2 anchor min(open0, SMA360) latch arming; L3 trough+8 rebound+20 r5>0 r30>=-40; L4 staged 1 chunk/bar $123, client_id fills, stop/TP/trailing; L5 bar-1436 micro insurance $1.50. Retry: a rejected stage is re-sent next bar with an r-suffix client_id; stage 1 unfilled 10 bars after trigger abandons the shot. */
const MIC = 1000000n;
const CHUNK = 123n * MIC;
const MICRO = 1500000n;
const TP = 248n;
const SL = 145n;
const TRAIL_ARM = 130n;
const TRAIL_GIVE = 80n;
const KVOL = 3.8;
const ANCHOR_OFF = 79n;
const TROUGH_WAIT = 8;
const REBOUND_MIN = 20n;
const MAX_SHOTS = 2;
const COOLDOWN = 120;
const WIN_LO = 60;
const WIN_HI = 1350;
const INS_BAR = 1436;
const MAX_HIST = 480;
let SYM = 'CBBTC';
let open0: bigint | null = null;
let closes: bigint[] = [];
let rets: bigint[] = [];
let armed = false;
let trough: bigint | null = null;
let troughBar = -1;
let entered = false;
let triggerBar = -1;
let stageSent = 0;
let stageFilled = 0;
let pendingCid: string | null = null;
let pendingStage = 0;
let retryCount = 0;
let shots = 0;
let shotCounted = false;
let lastShotBar = -100000;
let exitSent = false;
let dustSent = false;
let posPeak = 0n;
let filledBuys = 0;
let insSent = false;
function resetShot(): void { entered = false; triggerBar = -1; stageSent = 0; stageFilled = 0; pendingCid = null; pendingStage = 0; retryCount = 0; exitSent = false; posPeak = 0n; shotCounted = false; dustSent = false; }
function resetArming(): void { armed = false; trough = null; troughBar = -1; }
await runBars({
  onHello(state) { const s = state.hello.symbols[0]; if (s !== undefined) SYM = s.symbol; },
  onBatch(state, batch) {
    const bar = batch.bars.find((b) => b.symbol === SYM);
    if (bar === undefined) return [];
    const c = BigInt(bar.c);
    const o = BigInt(bar.o);
    if (open0 === null) open0 = o;
    if (closes.length > 0) { const prev = closes[closes.length - 1] as bigint; const r = ((c - prev) * 10000n) / prev; rets.push(r); if (rets.length > 120) rets.shift(); }
    closes.push(c);
    if (closes.length > MAX_HIST) closes.shift();
    /* lifecycle resolution BEFORE the holding/flat split: fills decide stage counts, latch reset, exit retry */
    for (const f of batch.fills) {
      if (f.status === 'filled' && f.side === 'buy') {
        filledBuys++;
        if (pendingCid !== null && f.client_id === pendingCid) { stageFilled++; if (pendingStage === 1 && !shotCounted) { shots++; shotCounted = true; } pendingCid = null; pendingStage = 0; }
      } else if (f.status === 'filled' && f.side === 'sell') { resetShot(); resetArming(); } else if (f.status === 'rejected') { if (pendingCid !== null && f.client_id === pendingCid) { pendingCid = null; pendingStage = 0; } if (f.side === 'sell') { exitSent = false; dustSent = false; } }
    }
    const n = closes.length;
    if (n < 50) return [];
    if (state.warmingUp) return [];
    const i = state.seq - state.warmupBars;
    if (i < 0) return [];
    const held = state.positions.get(SYM);
    let holding = held != null && held.qty > 0n;
    if (holding) {
      const val = state.value(SYM, held.qty);
      if (val < MIC) { holding = false; if (!dustSent) { dustSent = true; return [{ side: 'sell', symbol: SYM, qty: held.qty, max_slippage_bps: 100, client_id: `d${i}` }]; } return []; }
      const gain = ((val - held.cost) * 10000n) / held.cost;
      if (gain > posPeak) posPeak = gain;
      if (!exitSent && (gain <= -SL || gain >= TP || (posPeak >= TRAIL_ARM && gain <= posPeak - TRAIL_GIVE))) { exitSent = true; return [{ side: 'sell', symbol: SYM, qty: held.qty, max_slippage_bps: 100, client_id: `x${i}` }]; }
      if (exitSent) return [];
    }
    /* staging has NO !holding condition: a holding branch that does not exit falls through to here */
    if (entered) {
      if (stageSent >= 1 && stageFilled === 0 && i - triggerBar >= 10) { resetShot(); resetArming(); return []; }
      if (pendingCid === null && stageFilled < stageSent) { if (state.cash < CHUNK) return []; retryCount++; const cid = `c${triggerBar}s${stageSent}r${retryCount}`; pendingCid = cid; pendingStage = stageSent; return [{ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: 30, client_id: cid }]; }
      if (pendingCid === null && stageFilled === stageSent && stageSent < 3 && i > triggerBar) { if (state.cash < CHUNK) return []; const stage = stageSent + 1; const cid = `c${triggerBar}s${stage}`; stageSent = stage; pendingCid = cid; pendingStage = stage; return [{ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: 30, client_id: cid }]; }
      return [];
    }
    /* latch arming + trigger */
    if (!holding && shots < MAX_SHOTS && i >= WIN_LO && i <= WIN_HI && i - lastShotBar >= COOLDOWN) {
      let maxClose = 0n;
      for (const x of closes) if (x > maxClose) maxClose = x;
      const w = Math.min(360, closes.length);
      let sum = 0n;
      for (let k = closes.length - w; k < closes.length; k++) sum += closes[k] as bigint;
      const sma = sum / BigInt(w);
      const anchor = (open0 as bigint) < sma ? (open0 as bigint) : sma;
      let dropHi = 0n;
      if (maxClose > 0n && c < maxClose) dropHi = ((maxClose - c) * 10000n) / maxClose;
      let dynDip = 130;
      if (rets.length >= 30) { let ss = 0; for (const r of rets) { const rn = Number(r); ss += rn * rn; } const rms = Math.sqrt(ss / rets.length); dynDip = Math.max(130, KVOL * rms * Math.sqrt(60)); }
      if (dropHi >= BigInt(Math.floor(dynDip)) && c * 10000n <= anchor * (10000n + ANCHOR_OFF)) { if (!armed) { armed = true; trough = c; troughBar = i; } }
      if (armed && trough !== null) {
        if (c < trough) { trough = c; troughBar = i; }
        if (i - troughBar >= TROUGH_WAIT) {
          const rebound = ((c - trough) * 10000n) / trough;
          const r5 = ((c - (closes[closes.length - 6] as bigint)) * 10000n) / (closes[closes.length - 6] as bigint);
          const r30 = ((c - (closes[closes.length - 31] as bigint)) * 10000n) / (closes[closes.length - 31] as bigint);
          if (rebound >= REBOUND_MIN && r5 > 0n && r30 >= -40n && state.cash >= CHUNK) { entered = true; triggerBar = i; lastShotBar = i; stageSent = 1; stageFilled = 0; pendingCid = `c${i}s1`; pendingStage = 1; retryCount = 0; shotCounted = false; return [{ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: 30, client_id: `c${i}s1` }]; }
        }
      }
    }
    /* L5 guardrail insurance: bar 1436, zero filled trades, cash >= $2 -> micro-buy $1.50 */
    if (i === INS_BAR && filledBuys === 0 && !insSent && state.cash >= 2n * MIC) { insSent = true; return [{ side: 'buy', symbol: SYM, notional_quote_units: MICRO, max_slippage_bps: 30, client_id: `ins${i}` }]; }
    return [];
  },
});
