# HSK Agent Trader

Agent trading otonom di **HSKChain Testnet (chain 133)** yang swap di **HSKSwap** (deployment Uniswap V3 di HSK testnet), dibangun untuk **HSKChain Horizon Hackathon — track AI Agent Trading**.

Agent memantau harga HSK di pool HSKSwap vs harga referensi CoinGecko, mengambil keputusan rule-based (mean-reversion deviasi + filter momentum), mengeksekusi swap lewat SwapRouter02 dengan ethers.js, dan melindungi modal dengan stop-loss, batas posisi/harian, serta kill switch. Semua posisi, PnL, dan log keputusan bisa ditanya lewat dashboard web + chat box.

> Status: kode lengkap + unit test + dry-run terverifikasi. Swap live menunggu (a) akses RPC chain 133 dari mesin eksekusi dan (b) saldo tHSK dari faucet — lihat [Verifikasi](#verifikasi).

## Arsitektur

```
CoinGecko API ──► harga referensi HSK/USD ──┐
                                            ├─► Signal (deviasi + EMA) ─► Strategy (BUY/SELL/HOLD)
HSKSwap pool slot0 ──► harga pool USDT/HSK ─┘            │
                                                         ▼
Dashboard ◄── state.json ◄── Agent loop ──► Risk (stop-loss, caps, kill switch)
   ▲                            │
   └── chat PnL                 └──► Executor (ethers v6) ──► SwapRouter02.exactInputSingle
```

| Modul | Tugas |
|---|---|
| `src/signal.js` | Harga referensi CoinGecko; harga pool dari `slot0().sqrtPriceX96`; discovery pool via `factory().getPool()`; EMA |
| `src/strategy.js` | Keputusan murni & deterministik: deviasi pool vs referensi > ±1,5% → BUY/SELL, dengan momentum guard EMA dan cek posisi/saldo |
| `src/risk.js` | Stop-loss posisi (−8%), max posisi $50, max rugi harian $10, max 20 trade/hari, kill switch (file `KILL_SWITCH` atau flag state) |
| `src/executor.js` | ethers v6: baca kunci wallet, approve, `exactInputSingle`, wrap HSK→WHSK |
| `src/agent.js` | Loop utama: signal → decide → risk → execute/dry-run → catat state |
| `src/state.js` | Persistensi `data/state.json`: posisi, trade, PnL harian, log keputusan |
| `src/server.js` + `public/index.html` | Dashboard statis + API state + chat PnL (keyword-based dari state) |
| `config.js` | Semua parameter: chain, RPC, kontrak, strategi, risk |

## Kontrak testnet yang dipakai (chain 133)

Ditemukan & diverifikasi via Blockscout `testnet-explorer.hskchain.net` (27 Nov 2026):

| Kontrak | Alamat | Catatan |
|---|---|---|
| HSKSwap SwapRouter02 | `0x46cBccE3c74E95d1761435d52B0b9Abc9e2FEAC0` | Terverifikasi; 250 tx / 176 token transfer (router aktif). Alternatif: `0xa6914E66690c6794244B5f66a09eAEbf66254237` |
| WHSK (Wrapped HSK) | `0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6` | Terverifikasi |
| USDT (Tether USD) | `0xbE6cAD380f232d848C788d2d7D65DC9A50d2eCC3` | Terverifikasi |
| Factory & Pool | — | Tidak di-hardcode: agent membaca `router.factory()` lalu `factory.getPool(WHSK, USDT, fee)` untuk fee 500/3000/10000 saat runtime |

Chain: HSKChain Testnet, chain ID **133**, RPC resmi `https://testnet.hsk.xyz`, explorer `https://testnet-explorer.hskchain.net`.

## Cara jalan

```bash
cd ~/workspace/hackathons/hskchain
npm install

npm test              # unit test strategi/signal/risk (14 test)
npm run dryrun        # dry-run offline: harga CoinGecko live + skenario deviasi + calldata & tx tertanda lokal (tidak disiarkan)
npm run check         # cek konektivitas RPC, saldo, discovery pool
npm run verify-swap   # 1 swap testnet nyata: wrap HSK -> swap WHSK->USDT (butuh RPC + tHSK)
npm run agent:dry     # 1 tick agent tanpa kirim tx
npm run agent         # agent live (loop 60 detik)
npm run dashboard     # http://localhost:8741
```

Wallet: dibaca dari `~/workspace/wallets/2026-11-14-evm-sol.json` (burn #1, mode 600) — kunci tidak pernah dicetak. Ganti via env `HSK_WALLET_FILE` / `HSK_WALLET_INDEX`. RPC bisa diganti via env `HSK_RPC_URL`.

### Faucet tHSK (testnet, gratis)

Wallet agent butuh sedikit tHSK untuk gas + modal swap verifikasi:

1. Faucet resmi: `https://testnet-explorer.hsk.xyz/faucet`
2. Faucet thirdweb: halaman chain HashKey Chain Testnet di thirdweb.com → "Get 0.01 tHSK" (0,01/hari)

Gas testnet ~1,84 gwei; satu swap ≈ 0,0004 HSK, jadi 0,01 tHSK cukup untuk belasan tx.

### Kill switch

- Buat file `KILL_SWITCH` di root proyek, **atau**
- Ketik `kill on` di chat dashboard (`kill off` untuk mematikan).

## Verifikasi

Sudah terverifikasi dari VM ini (27 Nov 2026):

- ✅ Unit test 14/14 lolos (`npm test`).
- ✅ Dry-run (`npm run dryrun`): harga referensi live CoinGecko ($0,080007 saat uji), 3 skenario deviasi menghasilkan BUY/SELL/HOLD yang benar, calldata `exactInputSingle` (selector `0x04e45aaf`) dibangun dengan ABI router asli, dan transaksi ditandatangani lokal — bukti di `data/dryrun-proof.json` (tx **tidak** disiarkan).
- ✅ Dashboard + chat API jalan (`/api/state`, `/api/chat` menjawab PnL/status dari state).
- ✅ Alamat kontrak diverifikasi ada di chain via explorer API; router aktif dipilih dari aktivitas tx.

Belum terverifikasi (jujur apa adanya):

- ❌ Swap live: dari VM ini, RPC resmi `testnet.hsk.xyz` dan `hashkeychain-testnet.alt.technology` tidak terjangkau (egress proxy mem-blackhole host RPC; IP Cloudflare langsung juga timeout). RPC publik lain: thirdweb `133.rpc.thirdweb.com` hanya menjawab method trivial (method state kena rate-limit/error), Ankr/dRPC butuh API key. Explorer API (Blockscout) bisa dibaca tapi modul proxy untuk broadcast mati.
- ❌ Saldo wallet agent = 0 tHSK (semua 12 burn wallet dicek via explorer: 0). Faucet butuh interaksi web UI.

Untuk menyelesaikan verifikasi swap: jalankan dari mesin yang bisa menjangkau `https://testnet.hsk.xyz`, ambil tHSK dari faucet untuk wallet agent, lalu `npm run verify-swap`.

## Catatan hackathon

- Proyek ini **testnet-only**. Syarat eligibility demo HSKChain Horizon mewajibkan deploy kontrak di **mainnet HSK (chain 177)** — keputusan gas mainnet masih menunggu persetujuan user, jadi belum ada deploy mainnet dan belum ada submit ke DoraHacks.
- Deadline submit: 3 Des 2026 11:00 WIB.
