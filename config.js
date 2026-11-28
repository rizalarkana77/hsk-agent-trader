// HSK Agent Trader — konfigurasi terpusat.
// Semua alamat kontrak di bawah adalah TESTNET HSK Chain (chain 133),
// ditemukan & diverifikasi via Blockscout testnet-explorer.hskchain.net (27 Nov 2026).
// JANGAN pakai alamat ini untuk mainnet (chain 177).

module.exports = {
  chain: {
    name: "HSKChain Testnet",
    chainId: 133,
    // RPC dicoba berurutan; yang pertama merespons dipakai.
    rpcUrls: [
      process.env.HSK_RPC_URL || "https://testnet.hsk.xyz",
      "https://hashkeychain-testnet.alt.technology",
      "https://133.rpc.thirdweb.com",
    ],
    explorer: "https://testnet-explorer.hskchain.net",
    nativeSymbol: "HSK",
  },

  contracts: {
    // HSKSwap = deployment Uniswap V3 di HSK testnet.
    // Router aktif (250 tx, 176 token transfer di explorer per 27 Nov 2026):
    swapRouter02: "0x46cBccE3c74E95d1761435d52B0b9Abc9e2FEAC0",
    // Router alternatif (128 tx, 0 token transfer) — cadangan:
    swapRouter02Alt: "0xa6914E66690c6794244B5f66a09eAEbf66254237",
    // Wrapped HSK (verified "Wrapped HSK"):
    whsk: "0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6",
    // Tether USD testnet (verified "Tether USD"):
    usdt: "0xbE6cAD380f232d848C788d2d7D65DC9A50d2eCC3",
    // Pool fee tier yang dicoba saat discovery (V3): 0.05%, 0.3%, 1%
    feeTiers: [500, 3000, 10000],
  },

  wallet: {
    // File kunci burn wallet (mode 600). Kunci TIDAK PERNAH dicetak ke log.
    keyFile: process.env.HSK_WALLET_FILE || "/home/hatch/workspace/wallets/2026-11-14-evm-sol.json",
    index: Number(process.env.HSK_WALLET_INDEX || 1), // burn #1
  },

  signal: {
    coingeckoId: "hashkey-ecopoints", // HashKey Platform Token (HSK)
    coingeckoUrl: "https://api.coingecko.com/api/v3/simple/price",
    pollIntervalMs: 60_000,
    emaFast: 5,
    emaSlow: 20,
  },

  strategy: {
    // Mean-reversion terhadap harga referensi CoinGecko:
    // pool lebih murah dari referensi > threshold -> BUY HSK
    // pool lebih mahal dari referensi > threshold -> SELL HSK
    deviationThresholdPct: 1.5,
    tradeSizeUsd: 5, // ukuran per trade (testnet, kecil)
    slippagePct: 1.0,
    // Filter momentum: jangan melawan tren kuat (EMA fast vs slow pada harga referensi)
    momentumGuardPct: 3.0,
  },

  risk: {
    maxPositionUsd: 50, // total eksposur HSK maksimum
    stopLossPct: 8, // keluar posisi bila PnL posisi < -8%
    maxDailyLossUsd: 10, // berhenti trading hari itu bila rugi terealisasi > $10
    maxTradesPerDay: 20,
    killSwitchFile: "KILL_SWITCH", // buat file ini di root proyek untuk menghentikan agent
  },

  server: {
    port: Number(process.env.PORT || 8741),
  },
};
