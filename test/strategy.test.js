// Unit test untuk modul murni: strategy.decide, signal.priceFromSqrtPriceX96/ema, risk.
const { test } = require("node:test");
const assert = require("node:assert");
const { decide } = require("../src/strategy");
const { priceFromSqrtPriceX96, ema } = require("../src/signal");
const { evaluateRisk, positionPnlUsd } = require("../src/risk");

const PARAMS = { deviationThresholdPct: 1.5, tradeSizeUsd: 5, momentumGuardPct: 3.0, maxPositionUsd: 50 };
const base = {
  emaFast: 0.09, emaSlow: 0.09,
  position: { hsk: 0, avgEntryUsd: null },
  balances: { usdt: 100, hsk: 0 },
};

test("decide: pool murah > threshold -> BUY", () => {
  const d = decide({ ...base, poolPriceUsd: 0.08, refPriceUsd: 0.09 }, PARAMS);
  assert.equal(d.action, "BUY");
  assert.equal(d.sizeUsd, 5);
});

test("decide: pool mahal > threshold + punya posisi -> SELL", () => {
  const d = decide({ ...base, poolPriceUsd: 0.10, refPriceUsd: 0.09, position: { hsk: 100, avgEntryUsd: 0.08 } }, PARAMS);
  assert.equal(d.action, "SELL");
});

test("decide: pool mahal tapi tanpa posisi -> HOLD", () => {
  const d = decide({ ...base, poolPriceUsd: 0.10, refPriceUsd: 0.09 }, PARAMS);
  assert.equal(d.action, "HOLD");
});

test("decide: deviasi kecil -> HOLD", () => {
  const d = decide({ ...base, poolPriceUsd: 0.0905, refPriceUsd: 0.09 }, PARAMS);
  assert.equal(d.action, "HOLD");
});

test("decide: momentum guard menahan BUY saat tren turun kuat", () => {
  const d = decide({ ...base, poolPriceUsd: 0.08, refPriceUsd: 0.09, emaFast: 0.08, emaSlow: 0.09 }, PARAMS);
  assert.equal(d.action, "HOLD");
  assert.match(d.reason, /momentum guard/);
});

test("decide: posisi maksimum -> HOLD", () => {
  const d = decide({ ...base, poolPriceUsd: 0.08, refPriceUsd: 0.09, position: { hsk: 1000, avgEntryUsd: 0.05 } }, PARAMS);
  assert.equal(d.action, "HOLD");
});

test("decide: saldo USDT kurang -> HOLD", () => {
  const d = decide({ ...base, poolPriceUsd: 0.08, refPriceUsd: 0.09, balances: { usdt: 1, hsk: 0 } }, PARAMS);
  assert.equal(d.action, "HOLD");
});

test("priceFromSqrtPriceX96: harga 1.0 (dec sama) -> sqrt = 2^96", () => {
  const p = priceFromSqrtPriceX96(2n ** 96n, 18, 18);
  assert.ok(Math.abs(p - 1) < 1e-12);
});

test("priceFromSqrtPriceX96: harga 4.0 -> sqrt = 2*2^96", () => {
  const p = priceFromSqrtPriceX96(2n * 2n ** 96n, 18, 18);
  assert.ok(Math.abs(p - 4) < 1e-12);
});

test("priceFromSqrtPriceX96: penyesuaian desimal USDT(6)/WHSK(18)", () => {
  // price_raw = 1 (1 token1_raw per token0_raw), dec0=6, dec1=18 -> 10^(6-18)=1e-12
  const p = priceFromSqrtPriceX96(2n ** 96n, 6, 18);
  assert.ok(Math.abs(p - 1e-12) < 1e-24);
});

test("ema: nilai pertama = input, lalu bergerak ke arah input", () => {
  assert.equal(ema(null, 10, 5), 10);
  const v = ema(10, 20, 5);
  assert.ok(v > 10 && v < 20);
});

test("risk: stop-loss memicu forceExit", () => {
  const state = { killSwitch: false, position: { hsk: 100, avgEntryUsd: 0.10 }, daily: {} };
  const r = evaluateRisk({ state, poolPriceUsd: 0.09, risk: { stopLossPct: 8, maxDailyLossUsd: 10, maxTradesPerDay: 20, killSwitchFile: "KILL_SWITCH" }, rootDir: "/nonexistent" });
  assert.equal(r.forceExit, true);
});

test("risk: kill switch state memblokir trading", () => {
  const state = { killSwitch: true, position: { hsk: 0, avgEntryUsd: null }, daily: {} };
  const r = evaluateRisk({ state, poolPriceUsd: 0.09, risk: { stopLossPct: 8, maxDailyLossUsd: 10, maxTradesPerDay: 20, killSwitchFile: "KILL_SWITCH" }, rootDir: "/nonexistent" });
  assert.equal(r.allowed, false);
});

test("positionPnlUsd: hitung benar", () => {
  assert.ok(Math.abs(positionPnlUsd({ hsk: 100, avgEntryUsd: 0.08 }, 0.09) - 1) < 1e-9);
  assert.equal(positionPnlUsd({ hsk: 0, avgEntryUsd: null }, 0.09), 0);
});
