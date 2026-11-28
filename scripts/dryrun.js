// Dry-run offline: bukti pipeline keputusan + konstruksi transaksi tanpa broadcast.
// - Harga referensi diambil LIVE dari CoinGecko.
// - Harga pool disimulasikan pada beberapa skenario deviasi (pool nyata butuh RPC).
// - Calldata exactInputSingle dibangun dengan ABI router asli + tx ditandatangani
//   lokal dengan nonce/gasPrice mock (TIDAK dikirim ke jaringan).
// Jalankan: node scripts/dryrun.js  -> menulis data/dryrun-proof.json
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const config = require("../config");
const signal = require("../src/signal");
const { decide } = require("../src/strategy");
const executor = require("../src/executor");

(async () => {
  const ref = await signal.fetchReferencePrice();
  console.log(`Harga referensi CoinGecko HSK: $${ref.priceUsd} (24h ${ref.change24hPct}%)`);

  const wallet = executor.loadWallet(null); // tanpa provider: hanya untuk alamat + signing lokal
  const scenarios = [
    { name: "pool -3% (murah)", dev: -3, position: { hsk: 0, avgEntryUsd: null } },
    { name: "pool +3% (mahal, ada posisi)", dev: 3, position: { hsk: 50, avgEntryUsd: ref.priceUsd } },
    { name: "pool +0.5% (netral)", dev: 0.5, position: { hsk: 0, avgEntryUsd: null } },
  ];

  const proof = {
    generatedAt: new Date().toISOString(),
    note: "DRY-RUN — tidak ada transaksi yang disiarkan. Harga pool disimulasikan; harga referensi live dari CoinGecko.",
    referencePriceUsd: ref.priceUsd,
    wallet: wallet.address,
    router: config.contracts.swapRouter02,
    scenarios: [],
  };

  const iface = new ethers.Interface(executor.ROUTER_ABI);
  for (const sc of scenarios) {
    const poolPrice = ref.priceUsd * (1 + sc.dev / 100);
    const d = decide(
      { poolPriceUsd: poolPrice, refPriceUsd: ref.priceUsd, emaFast: ref.priceUsd, emaSlow: ref.priceUsd, position: sc.position, balances: { usdt: 100, hsk: 10 } },
      { ...config.strategy, maxPositionUsd: config.risk.maxPositionUsd }
    );
    console.log(`\nSkenario "${sc.name}": pool=$${poolPrice.toFixed(4)} -> ${d.action} (${d.reason})`);
    const entry = { scenario: sc.name, poolPriceUsd: poolPrice, decision: d };
    if (d.action !== "HOLD") {
      const uDec = 6, wDec = 18; // USDT 6 desimal, WHSK 18 (diverifikasi ulang saat live via decimals())
      const amountInRaw = d.action === "BUY"
        ? ethers.parseUnits(d.sizeUsd.toFixed(uDec), uDec)
        : ethers.parseUnits((d.sizeUsd / poolPrice).toFixed(wDec), wDec);
      const expectedOutRaw = d.action === "BUY"
        ? ethers.parseUnits((d.sizeUsd / poolPrice).toFixed(wDec), wDec)
        : ethers.parseUnits(d.sizeUsd.toFixed(uDec), uDec);
      const params = executor.buildSwapParams({
        side: d.action, amountInRaw, fee: 3000, recipient: wallet.address,
        expectedOutRaw, slippagePct: config.strategy.slippagePct,
      });
      const calldata = iface.encodeFunctionData("exactInputSingle", [params]);
      // Tx ditandatangani lokal dengan nonce/gas mock — bukti konstruksi valid, TIDAK disiarkan.
      const txReq = {
        to: config.contracts.swapRouter02, data: calldata, value: 0n,
        nonce: 0, gasLimit: 300000n, gasPrice: ethers.parseUnits("2", "gwei"),
        chainId: config.chain.chainId, type: 0,
      };
      const signed = await wallet.signTransaction(txReq);
      const parsed = ethers.Transaction.from(signed);
      entry.calldata = calldata;
      entry.signedTxHashLocal = parsed.hash;
      entry.signedTx = signed;
      console.log(`  calldata: ${calldata.slice(0, 74)}...`);
      console.log(`  signed tx (lokal, tidak disiarkan): hash ${parsed.hash}`);
    }
    proof.scenarios.push(entry);
  }

  const out = path.join(__dirname, "..", "data", "dryrun-proof.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(proof, null, 2));
  console.log(`\nBukti dry-run ditulis ke ${out}`);
})().catch((e) => {
  console.error("FATAL:", e.message);
  process.exit(1);
});
