// Risk module: stop-loss, batas posisi/harian, kill switch.
// Semua fungsi murni kecuali isKillSwitchActive (cek file).
const fs = require("fs");
const path = require("path");

function isKillSwitchActive(rootDir, fileName, state) {
  if (state && state.killSwitch) return true;
  try {
    return fs.existsSync(path.join(rootDir, fileName));
  } catch {
    return false;
  }
}

/**
 * Evaluasi apakah trading boleh jalan dan apakah posisi harus ditutup paksa.
 * @returns {{allowed:boolean, forceExit:boolean, reasons:string[]}}
 */
function evaluateRisk({ state, poolPriceUsd, risk, rootDir }) {
  const reasons = [];
  let allowed = true;
  let forceExit = false;

  if (isKillSwitchActive(rootDir, risk.killSwitchFile, state)) {
    allowed = false;
    reasons.push("kill switch aktif");
  }

  const today = new Date().toISOString().slice(0, 10);
  const day = state.daily[today] || { realizedPnlUsd: 0, trades: 0 };

  if (day.trades >= risk.maxTradesPerDay) {
    allowed = false;
    reasons.push(`batas trade harian tercapai (${day.trades}/${risk.maxTradesPerDay})`);
  }
  if (day.realizedPnlUsd <= -risk.maxDailyLossUsd) {
    allowed = false;
    reasons.push(`batas rugi harian tercapai ($${day.realizedPnlUsd.toFixed(2)})`);
  }

  // Stop-loss posisi
  const pos = state.position;
  if (pos.hsk > 0 && pos.avgEntryUsd) {
    const pnlPct = ((poolPriceUsd - pos.avgEntryUsd) / pos.avgEntryUsd) * 100;
    if (pnlPct <= -risk.stopLossPct) {
      forceExit = true;
      reasons.push(`stop-loss: PnL posisi ${pnlPct.toFixed(2)}% <= -${risk.stopLossPct}%`);
    }
  }

  return { allowed, forceExit, reasons };
}

/** PnL posisi terbuka (USD) pada harga sekarang. */
function positionPnlUsd(position, priceUsd) {
  if (!position || position.hsk <= 0 || !position.avgEntryUsd) return 0;
  return position.hsk * (priceUsd - position.avgEntryUsd);
}

module.exports = { isKillSwitchActive, evaluateRisk, positionPnlUsd };
