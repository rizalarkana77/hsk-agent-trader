// Executor: swap via HSKSwap SwapRouter02 (Uniswap V3 exactInputSingle) memakai ethers v6.
// Kunci dibaca dari file wallet burn (mode 600) di dalam proses ini saja — TIDAK pernah dicetak.
const fs = require("fs");
const { ethers } = require("ethers");
const config = require("../config");

const ROUTER_ABI = [
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256 amountOut)",
  "function factory() view returns (address)",
  "function WETH9() view returns (address)",
];
const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
];
const WHSK_ABI = [...ERC20_ABI, "function deposit() payable", "function withdraw(uint256)"];

function loadWallet(provider) {
  const raw = fs.readFileSync(config.wallet.keyFile, "utf8");
  const data = JSON.parse(raw);
  const entry = data.evm.find((e) => e.n === config.wallet.index);
  if (!entry) throw new Error(`wallet #${config.wallet.index} tidak ditemukan di file kunci`);
  return new ethers.Wallet(entry.private_key, provider);
}

async function connectProvider() {
  let lastErr = null;
  for (const url of config.chain.rpcUrls) {
    try {
      const p = new ethers.JsonRpcProvider(url, config.chain.chainId, { staticNetwork: true });
      const net = await Promise.race([
        p.getNetwork(),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 12000)),
      ]);
      if (Number(net.chainId) !== config.chain.chainId) throw new Error(`chainId ${net.chainId} != ${config.chain.chainId}`);
      return { provider: p, rpcUrl: url };
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`semua RPC gagal: ${lastErr && lastErr.message}`);
}

async function getBalances(provider, address) {
  const whsk = new ethers.Contract(config.contracts.whsk, ERC20_ABI, provider);
  const usdt = new ethers.Contract(config.contracts.usdt, ERC20_ABI, provider);
  const [native, wBal, uBal, wDec, uDec] = await Promise.all([
    provider.getBalance(address),
    whsk.balanceOf(address),
    usdt.balanceOf(address),
    whsk.decimals(),
    usdt.decimals(),
  ]);
  return {
    hsk: Number(ethers.formatEther(native)),
    whsk: Number(ethers.formatUnits(wBal, wDec)),
    usdt: Number(ethers.formatUnits(uBal, uDec)),
    raw: { native, wBal, uBal, wDec: Number(wDec), uDec: Number(uDec) },
  };
}

/** Bangun parameter exactInputSingle (dipakai executor & dry-run). */
function buildSwapParams({ side, amountInRaw, fee, recipient, expectedOutRaw, slippagePct }) {
  const minOut = (expectedOutRaw * BigInt(Math.round((100 - slippagePct) * 100))) / 10000n;
  const tokenIn = side === "BUY" ? config.contracts.usdt : config.contracts.whsk;
  const tokenOut = side === "BUY" ? config.contracts.whsk : config.contracts.usdt;
  return { tokenIn, tokenOut, fee, recipient, amountIn: amountInRaw, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n };
}

async function ensureAllowance(token, owner, spender, neededRaw) {
  const current = await token.allowance(owner, spender);
  if (current >= neededRaw) return null;
  const tx = await token.approve(spender, neededRaw);
  return tx.wait();
}

/**
 * Eksekusi swap nyata. side BUY = USDT -> WHSK, SELL = WHSK -> USDT.
 * amountInRaw & expectedOutRaw dalam unit raw token masing-masing.
 */
async function executeSwap({ wallet, side, amountInRaw, expectedOutRaw, fee }) {
  const router = new ethers.Contract(config.contracts.swapRouter02, ROUTER_ABI, wallet);
  const tokenInAddr = side === "BUY" ? config.contracts.usdt : config.contracts.whsk;
  const tokenIn = new ethers.Contract(tokenInAddr, ERC20_ABI, wallet);
  await ensureAllowance(tokenIn, wallet.address, config.contracts.swapRouter02, amountInRaw);
  const params = buildSwapParams({
    side,
    amountInRaw,
    fee,
    recipient: wallet.address,
    expectedOutRaw,
    slippagePct: config.strategy.slippagePct,
  });
  const tx = await router.exactInputSingle(params);
  const receipt = await tx.wait();
  return { txHash: tx.hash, blockNumber: receipt.blockNumber, gasUsed: receipt.gasUsed.toString(), status: receipt.status };
}

/** Wrap HSK native -> WHSK bila perlu untuk SELL. */
async function wrapHsk(wallet, amountRaw) {
  const whsk = new ethers.Contract(config.contracts.whsk, WHSK_ABI, wallet);
  const tx = await whsk.deposit({ value: amountRaw });
  return tx.wait();
}

module.exports = { loadWallet, connectProvider, getBalances, buildSwapParams, executeSwap, wrapHsk, ROUTER_ABI };
