// State persisten agent (JSON di data/state.json): posisi, trade, PnL, log keputusan.
const fs = require("fs");
const path = require("path");

const STATE_PATH = path.join(__dirname, "..", "data", "state.json");

function defaultState() {
  return {
    version: 1,
    startedAt: new Date().toISOString(),
    killSwitch: false,
    position: { hsk: 0, avgEntryUsd: null },
    balances: { hsk: 0, whsk: 0, usdt: 0 },
    lastSignal: null, // {poolPriceUsd, refPriceUsd, deviationPct, emaFast, emaSlow, ts}
    lastDecision: null,
    trades: [], // {ts, side, sizeUsd, priceUsd, amountIn, amountOut, txHash, status, reason}
    decisions: [], // log keputusan terakhir (maks 100)
    daily: {}, // "YYYY-MM-DD": {realizedPnlUsd, trades}
    pool: null, // info pool hasil discovery
  };
}

function loadState() {
  try {
    const raw = fs.readFileSync(STATE_PATH, "utf8");
    return { ...defaultState(), ...JSON.parse(raw) };
  } catch {
    return defaultState();
  }
}

function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

function logDecision(state, entry) {
  state.decisions.push({ ts: new Date().toISOString(), ...entry });
  if (state.decisions.length > 100) state.decisions = state.decisions.slice(-100);
  state.lastDecision = state.decisions[state.decisions.length - 1];
}

/** Catat trade terealisasi + update posisi & PnL harian. */
function recordTrade(state, trade) {
  state.trades.push(trade);
  const today = new Date().toISOString().slice(0, 10);
  if (!state.daily[today]) state.daily[today] = { realizedPnlUsd: 0, trades: 0 };
  state.daily[today].trades += 1;

  if (trade.side === "BUY") {
    const newHsk = state.position.hsk + trade.amountOut;
    const prevCost = (state.position.avgEntryUsd || 0) * state.position.hsk;
    state.position.avgEntryUsd = newHsk > 0 ? (prevCost + trade.sizeUsd) / newHsk : null;
    state.position.hsk = newHsk;
  } else if (trade.side === "SELL") {
    const sold = Math.min(trade.amountIn, state.position.hsk);
    const costBasis = (state.position.avgEntryUsd || 0) * sold;
    const proceeds = trade.amountOut; // USDT diterima
    state.daily[today].realizedPnlUsd += proceeds - costBasis;
    state.position.hsk -= sold;
    if (state.position.hsk <= 1e-12) {
      state.position.hsk = 0;
      state.position.avgEntryUsd = null;
    }
  }
}

module.exports = { loadState, saveState, logDecision, recordTrade, STATE_PATH };
