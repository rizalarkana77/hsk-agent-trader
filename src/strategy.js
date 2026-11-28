// Decision layer: rule-based, deterministic, murni (tanpa I/O) agar bisa diuji unit.
// Strategi: mean-reversion deviasi harga pool vs harga referensi (CoinGecko),
// dengan filter momentum EMA pada harga referensi.

/**
 * @param {object} input
 * @param {number} input.poolPriceUsd   harga HSK di pool (USDT per HSK)
 * @param {number} input.refPriceUsd    harga referensi CoinGecko (USD per HSK)
 * @param {number|null} input.emaFast   EMA cepat harga referensi
 * @param {number|null} input.emaSlow   EMA lambat harga referensi
 * @param {object} input.position       { hsk: number, avgEntryUsd: number|null }
 * @param {object} input.balances       { usdt: number, hsk: number }
 * @param {object} params               { deviationThresholdPct, tradeSizeUsd, momentumGuardPct, maxPositionUsd }
 * @returns {{action:'BUY'|'SELL'|'HOLD', sizeUsd:number, reason:string, deviationPct:number}}
 */
function decide(input, params) {
  const { poolPriceUsd, refPriceUsd, emaFast, emaSlow, position, balances } = input;
  const deviationPct = ((poolPriceUsd - refPriceUsd) / refPriceUsd) * 100;

  // Filter momentum: tren referensi kuat naik -> jangan jual; kuat turun -> jangan beli.
  let trendPct = 0;
  if (emaFast != null && emaSlow != null && emaSlow > 0) {
    trendPct = ((emaFast - emaSlow) / emaSlow) * 100;
  }

  // Pool murah vs referensi -> BUY (beli HSK pakai USDT)
  if (deviationPct <= -params.deviationThresholdPct) {
    if (trendPct <= -params.momentumGuardPct) {
      return { action: "HOLD", sizeUsd: 0, deviationPct, reason: `pool murah ${deviationPct.toFixed(2)}% tapi tren referensi turun kuat (${trendPct.toFixed(2)}%) — momentum guard` };
    }
    const positionUsd = position.hsk * poolPriceUsd;
    if (positionUsd >= params.maxPositionUsd) {
      return { action: "HOLD", sizeUsd: 0, deviationPct, reason: `pool murah ${deviationPct.toFixed(2)}% tapi posisi sudah maksimum ($${positionUsd.toFixed(2)})` };
    }
    if (balances.usdt < params.tradeSizeUsd) {
      return { action: "HOLD", sizeUsd: 0, deviationPct, reason: `pool murah ${deviationPct.toFixed(2)}% tapi saldo USDT kurang ($${balances.usdt.toFixed(2)})` };
    }
    const sizeUsd = Math.min(params.tradeSizeUsd, params.maxPositionUsd - positionUsd, balances.usdt);
    return { action: "BUY", sizeUsd, deviationPct, reason: `pool lebih murah ${Math.abs(deviationPct).toFixed(2)}% dari referensi — mean-reversion buy` };
  }

  // Pool mahal vs referensi -> SELL (jual HSK ke USDT), hanya bila punya posisi
  if (deviationPct >= params.deviationThresholdPct) {
    if (trendPct >= params.momentumGuardPct) {
      return { action: "HOLD", sizeUsd: 0, deviationPct, reason: `pool mahal ${deviationPct.toFixed(2)}% tapi tren referensi naik kuat (${trendPct.toFixed(2)}%) — momentum guard` };
    }
    if (position.hsk <= 0) {
      return { action: "HOLD", sizeUsd: 0, deviationPct, reason: `pool mahal ${deviationPct.toFixed(2)}% tapi tidak ada posisi HSK untuk dijual` };
    }
    const sizeUsd = Math.min(params.tradeSizeUsd, position.hsk * poolPriceUsd);
    return { action: "SELL", sizeUsd, deviationPct, reason: `pool lebih mahal ${deviationPct.toFixed(2)}% dari referensi — mean-reversion sell` };
  }

  return { action: "HOLD", sizeUsd: 0, deviationPct, reason: `deviasi ${deviationPct.toFixed(2)}% di dalam threshold ±${params.deviationThresholdPct}%` };
}

module.exports = { decide };
