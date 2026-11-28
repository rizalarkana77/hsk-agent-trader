// Cek konektivitas: RPC, saldo wallet, discovery pool, harga referensi.
// Jalankan: node scripts/check.js
const config = require("../config");
const signal = require("../src/signal");
const executor = require("../src/executor");

(async () => {
  console.log("== CoinGecko (harga referensi HSK)");
  try {
    const ref = await signal.fetchReferencePrice();
    console.log(`   HSK = $${ref.priceUsd} (24h ${ref.change24hPct}%)`);
  } catch (e) {
    console.log("   GAGAL:", e.message);
  }

  console.log("== RPC HSK testnet (chain 133)");
  let provider, rpcUrl;
  try {
    ({ provider, rpcUrl } = await executor.connectProvider());
    console.log("   OK via", rpcUrl);
  } catch (e) {
    console.log("   GAGAL:", e.message);
    console.log("   Catatan: dari VM ini RPC resmi testnet.hsk.xyz tidak terjangkau (egress proxy).");
    process.exit(2);
  }

  const wallet = executor.loadWallet(provider);
  console.log("== Wallet agent:", wallet.address);
  const bal = await executor.getBalances(provider, wallet.address);
  console.log(`   HSK native: ${bal.hsk} | WHSK: ${bal.whsk} | USDT: ${bal.usdt}`);
  if (bal.hsk === 0) console.log("   Saldo 0 — ambil faucet testnet dulu (lihat README).");

  console.log("== Discovery pool WHSK/USDT");
  const pool = await signal.discoverPool(provider);
  if (!pool) {
    console.log("   Pool tidak ditemukan di factory router.");
    process.exit(3);
  }
  console.log(`   pool ${pool.pool} fee ${pool.fee} factory ${pool.factory}`);
  const price = await signal.fetchPoolPrice(provider, pool);
  console.log(`   harga pool: $${price.priceUsd} USDT/HSK (tick ${price.tick}, liquidity ${price.liquidity})`);
})().catch((e) => {
  console.error("FATAL:", e.message);
  process.exit(1);
});
