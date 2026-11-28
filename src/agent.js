// Agent utama: loop signal -> decide -> risk -> execute (atau dry-run).
// Jalankan:  node src/agent.js            (live, butuh RPC + saldo testnet)
//            node src/agent.js --dry-run  (tanpa kirim tx; keputusan + calldata dicatat)
const { ethers } = require("ethers");
const config = require("../config");
const signal = require("./signal");
const { decide } = require("./strategy");
const risk = require("./risk");
const { loadState, saveState, logDecision, recordTrade } = require("./state");
const executor = require("./executor");

const DRY_RUN = process.argv.includes("--dry-run");
const ROOT = require("path").join(__dirname, "..");

async function tick(ctx) {
  const { provider, wallet, poolInfo } = ctx;
  const state = ctx.state;

  const ref = await signal.fetchReferencePrice();
  state.emaFast = signal.ema(state.emaFast, ref.priceUsd, config.signal.emaFast);
  state.emaSlow = signal.ema(state.emaSlow, ref.priceUsd, config.signal.emaSlow);

  const pool = await signal.fetchPoolPrice(provider, poolInfo);
  const balances = await executor.getBalances(provider, wallet.address);
  state.balances = { hsk: balances.hsk, whsk: balances.whsk, usdt: balances.usdt };

  const deviationPct = ((pool.priceUsd - ref.priceUsd) / ref.priceUsd) * 100;
  state.lastSignal = {
    poolPriceUsd: pool.priceUsd,
    refPriceUsd: ref.priceUsd,
    deviationPct,
    emaFast: state.emaFast,
    emaSlow: state.emaSlow,
    ts: new Date().toISOString(),
  };

  const riskEval = risk.evaluateRisk({ state, poolPriceUsd: pool.priceUsd, risk: config.risk, rootDir: ROOT });

  let decision = decide(
    {
      poolPriceUsd: pool.priceUsd,
      refPriceUsd: ref.priceUsd,
      emaFast: state.emaFast,
      emaSlow: state.emaSlow,
      position: state.position,
      balances: { usdt: balances.usdt, hsk: balances.whsk + balances.hsk },
    },
    { ...config.strategy, maxPositionUsd: config.risk.maxPositionUsd }
  );

  if (riskEval.forceExit && state.position.hsk > 0) {
    decision = { action: "SELL", sizeUsd: state.position.hsk * pool.priceUsd, deviationPct, reason: "STOP-LOSS: " + riskEval.reasons.join("; ") };
  }

  logDecision(state, { ...decision, poolPriceUsd: pool.priceUsd, refPriceUsd: ref.priceUsd, risk: riskEval });
  console.log(`[${new Date().toISOString()}] pool=$${pool.priceUsd.toFixed(4)} ref=$${ref.priceUsd.toFixed(4)} dev=${deviationPct.toFixed(2)}% -> ${decision.action} (${decision.reason})`);

  if (decision.action === "HOLD" || !riskEval.allowed) {
    if (!riskEval.allowed) console.log("  risk block:", riskEval.reasons.join("; "));
    saveState(state);
    return;
  }

  // Konversi ukuran USD -> raw token
  const uDec = balances.raw.uDec;
  const wDec = balances.raw.wDec;
  let amountInRaw, expectedOutRaw;
  if (decision.action === "BUY") {
    amountInRaw = ethers.parseUnits(decision.sizeUsd.toFixed(uDec), uDec);
    expectedOutRaw = ethers.parseUnits((decision.sizeUsd / pool.priceUsd).toFixed(wDec), wDec);
  } else {
    const hskAmount = decision.sizeUsd / pool.priceUsd;
    amountInRaw = ethers.parseUnits(hskAmount.toFixed(wDec), wDec);
    expectedOutRaw = ethers.parseUnits(decision.sizeUsd.toFixed(uDec), uDec);
    // Pastikan WHSK cukup; wrap dari native bila kurang
    if (balances.raw.wBal < amountInRaw) {
      const need = amountInRaw - balances.raw.wBal;
      if (DRY_RUN) {
        console.log(`  [dry-run] akan wrap ${ethers.formatEther(need)} HSK -> WHSK`);
      } else {
        await executor.wrapHsk(wallet, need);
      }
    }
  }

  if (DRY_RUN) {
    const params = executor.buildSwapParams({
      side: decision.action,
      amountInRaw,
      fee: poolInfo.fee,
      recipient: wallet.address,
      expectedOutRaw,
      slippagePct: config.strategy.slippagePct,
    });
    const iface = new ethers.Interface(executor.ROUTER_ABI);
    const calldata = iface.encodeFunctionData("exactInputSingle", [params]);
    console.log(`  [dry-run] swap ${decision.action} $${decision.sizeUsd.toFixed(2)} calldata=${calldata.slice(0, 66)}...`);
    recordTrade(state, {
      ts: new Date().toISOString(), side: decision.action, sizeUsd: decision.sizeUsd,
      priceUsd: pool.priceUsd, amountIn: Number(ethers.formatUnits(amountInRaw, decision.action === "BUY" ? uDec : wDec)),
      amountOut: Number(ethers.formatUnits(expectedOutRaw, decision.action === "BUY" ? wDec : uDec)),
      txHash: null, status: "dry-run", reason: decision.reason,
    });
    saveState(state);
    return;
  }

  const res = await executor.executeSwap({ wallet, side: decision.action, amountInRaw, expectedOutRaw, fee: poolInfo.fee });
  console.log(`  tx ${res.txHash} block ${res.blockNumber} status ${res.status}`);
  recordTrade(state, {
    ts: new Date().toISOString(), side: decision.action, sizeUsd: decision.sizeUsd,
    priceUsd: pool.priceUsd, amountIn: Number(ethers.formatUnits(amountInRaw, decision.action === "BUY" ? uDec : wDec)),
    amountOut: Number(ethers.formatUnits(expectedOutRaw, decision.action === "BUY" ? wDec : uDec)),
    txHash: res.txHash, status: res.status === 1 ? "confirmed" : "failed", reason: decision.reason,
  });
  saveState(state);
}

async function main() {
  console.log(`HSK Agent Trader — ${DRY_RUN ? "DRY-RUN" : "LIVE"} — chain ${config.chain.chainId}`);
  const { provider, rpcUrl } = await executor.connectProvider();
  console.log("RPC:", rpcUrl);
  const wallet = executor.loadWallet(provider);
  console.log("Wallet:", wallet.address);
  const poolInfo = await signal.discoverPool(provider);
  if (!poolInfo) throw new Error("pool WHSK/USDT tidak ditemukan di factory router");
  console.log("Pool:", poolInfo.pool, "fee", poolInfo.fee);

  const state = loadState();
  state.pool = poolInfo;
  saveState(state);
  const ctx = { provider, wallet, poolInfo, state };

  await tick(ctx);
  if (process.argv.includes("--once")) return;
  setInterval(() => tick(ctx).catch((e) => console.error("tick error:", e.message)), config.signal.pollIntervalMs);
}

main().catch((e) => {
  console.error("FATAL:", e.message);
  process.exit(1);
});
