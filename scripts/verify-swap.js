// Verifikasi swap testnet nyata (1 tx): wrap HSK -> WHSK, lalu swap WHSK -> USDT via HSKSwap.
// Syarat: RPC chain 133 terjangkau + wallet punya tHSK (faucet). Lihat README.
// Jalankan: node scripts/verify-swap.js [jumlahHSK]
const { ethers } = require("ethers");
const config = require("../config");
const signal = require("../src/signal");
const executor = require("../src/executor");

(async () => {
  const amountHsk = process.argv[2] || "0.001";
  const { provider, rpcUrl } = await executor.connectProvider();
  console.log("RPC:", rpcUrl);
  const wallet = executor.loadWallet(provider);
  console.log("Wallet:", wallet.address);
  const bal = await executor.getBalances(provider, wallet.address);
  console.log(`Saldo: ${bal.hsk} HSK | ${bal.whsk} WHSK | ${bal.usdt} USDT`);
  if (bal.hsk < Number(amountHsk)) throw new Error("saldo HSK kurang — ambil faucet testnet dulu");

  const poolInfo = await signal.discoverPool(provider);
  if (!poolInfo) throw new Error("pool WHSK/USDT tidak ditemukan");
  console.log("Pool:", poolInfo.pool, "fee", poolInfo.fee);
  const price = await signal.fetchPoolPrice(provider, poolInfo);
  console.log(`Harga pool: $${price.priceUsd} USDT/HSK, liquidity ${price.liquidity}`);
  if (price.liquidity === "0") throw new Error("pool tidak punya likuiditas");

  const wrapRaw = ethers.parseEther(amountHsk);
  console.log(`Wrap ${amountHsk} HSK -> WHSK...`);
  await executor.wrapHsk(wallet, wrapRaw);

  const expectedOutRaw = ethers.parseUnits((Number(amountHsk) * price.priceUsd).toFixed(bal.raw.uDec), bal.raw.uDec);
  console.log("Swap WHSK -> USDT...");
  const res = await executor.executeSwap({ wallet, side: "SELL", amountInRaw: wrapRaw, expectedOutRaw, fee: poolInfo.fee });
  console.log(`Tx: ${res.txHash} (block ${res.blockNumber}, status ${res.status})`);
  console.log(`Explorer: ${config.chain.explorer}/tx/${res.txHash}`);
  const after = await executor.getBalances(provider, wallet.address);
  console.log(`Saldo akhir: ${after.hsk} HSK | ${after.whsk} WHSK | ${after.usdt} USDT`);
})().catch((e) => {
  console.error("FATAL:", e.message);
  process.exit(1);
});
