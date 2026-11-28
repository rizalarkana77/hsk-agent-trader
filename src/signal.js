// Signal engine: harga referensi (CoinGecko) vs harga pool HSKSwap V3 (slot0).
// Fungsi murni (priceFromSqrtPriceX96, ema) dipisah agar bisa diuji tanpa jaringan.
const { ethers } = require("ethers");
const config = require("../config");

const POOL_ABI = [
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)",
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function liquidity() view returns (uint128)",
];
const FACTORY_ABI = ["function getPool(address,address,uint24) view returns (address)"];
const ROUTER_ABI = ["function factory() view returns (address)", "function WETH9() view returns (address)"];
const ERC20_ABI = ["function decimals() view returns (uint8)", "function symbol() view returns (string)"];

/**
 * Harga token1 per token0 (unit manusia) dari sqrtPriceX96 Uniswap V3.
 * price_raw = (sqrtPriceX96 / 2^96)^2  -> token1_raw per token0_raw
 * price_human = price_raw * 10^(dec0 - dec1)
 */
function priceFromSqrtPriceX96(sqrtPriceX96, dec0, dec1) {
  const sp = BigInt(sqrtPriceX96);
  // Pakai floating dengan scaling agar tidak overflow: (sp / 2^96)^2
  const ratio = Number(sp) / 2 ** 96;
  const priceRaw = ratio * ratio;
  return priceRaw * 10 ** (dec0 - dec1);
}

/** Exponential moving average sederhana. */
function ema(prev, value, period) {
  if (prev === null || prev === undefined) return value;
  const k = 2 / (period + 1);
  return value * k + prev * (1 - k);
}

async function fetchReferencePrice(fetchFn = fetch) {
  const url = `${config.signal.coingeckoUrl}?ids=${config.signal.coingeckoId}&vs_currencies=usd&include_24hr_change=true`;
  const res = await fetchFn(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
  const j = await res.json();
  const d = j[config.signal.coingeckoId];
  if (!d || typeof d.usd !== "number") throw new Error("CoinGecko: harga HSK tidak ditemukan");
  return { priceUsd: d.usd, change24hPct: d.usd_24h_change ?? null, ts: Date.now() };
}

/**
 * Temukan pool WHSK/USDT di factory router untuk salah satu fee tier.
 * Mengembalikan { pool, fee, token0, token1, dec0, dec1 } atau null.
 */
async function discoverPool(provider) {
  const router = new ethers.Contract(config.contracts.swapRouter02, ROUTER_ABI, provider);
  const factoryAddr = await router.factory();
  const factory = new ethers.Contract(factoryAddr, FACTORY_ABI, provider);
  const { whsk, usdt } = config.contracts;
  for (const fee of config.contracts.feeTiers) {
    const pool = await factory.getPool(whsk, usdt, fee);
    if (pool && pool !== ethers.ZeroAddress) {
      const pc = new ethers.Contract(pool, POOL_ABI, provider);
      const [t0, t1] = await Promise.all([pc.token0(), pc.token1()]);
      const c0 = new ethers.Contract(t0, ERC20_ABI, provider);
      const c1 = new ethers.Contract(t1, ERC20_ABI, provider);
      const [dec0, dec1] = await Promise.all([c0.decimals(), c1.decimals()]);
      return { pool, fee, factory: factoryAddr, token0: t0, token1: t1, dec0: Number(dec0), dec1: Number(dec1) };
    }
  }
  return null;
}

/** Harga HSK dalam USDT dari pool V3. */
async function fetchPoolPrice(provider, poolInfo) {
  const pc = new ethers.Contract(poolInfo.pool, POOL_ABI, provider);
  const [slot0, liquidity] = await Promise.all([pc.slot0(), pc.liquidity()]);
  const priceT1PerT0 = priceFromSqrtPriceX96(slot0.sqrtPriceX96, poolInfo.dec0, poolInfo.dec1);
  const whskIsToken0 = poolInfo.token0.toLowerCase() === config.contracts.whsk.toLowerCase();
  // priceT1PerT0 = token1 per token0. Kita mau USDT per WHSK.
  const usdtPerWhsk = whskIsToken0 ? priceT1PerT0 : 1 / priceT1PerT0;
  return { priceUsd: usdtPerWhsk, sqrtPriceX96: slot0.sqrtPriceX96.toString(), tick: Number(slot0.tick), liquidity: liquidity.toString(), ts: Date.now() };
}

module.exports = { priceFromSqrtPriceX96, ema, fetchReferencePrice, discoverPool, fetchPoolPrice, POOL_ABI, FACTORY_ABI, ROUTER_ABI, ERC20_ABI };
