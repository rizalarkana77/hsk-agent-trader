# DoraHacks submission draft — HSKChain Horizon Hackathon Seoul (NOT submitted)

**Project name:** HSK Agent Trader

**Tagline:** An autonomous AI trading agent on HSKChain testnet — it watches the HSKSwap pool against a reference price, trades the deviation, and protects capital with hard risk limits.

**Track:** AI Agent Trading

## What it does

HSK Agent Trader is a rule-based autonomous agent that trades HSK/USDT on
HSKSwap (the Uniswap V3 deployment on HSKChain testnet, chain 133):

- **Signal:** reads the pool price from `slot0().sqrtPriceX96` (pool discovered
  at runtime via `router.factory().getPool(WHSK, USDT, fee)`), compares it
  against a live CoinGecko reference price, and tracks momentum with an EMA.
- **Strategy:** deterministic mean-reversion — pool deviation beyond ±1.5%
  versus the reference triggers BUY/SELL, guarded by the EMA momentum filter
  and position/balance checks.
- **Execution:** swaps through SwapRouter02 `exactInputSingle` with ethers v6,
  including HSK→WHSK wrapping and approvals.
- **Risk:** per-position stop-loss (−8%), max position $50, max daily loss
  $10, max 20 trades/day, and a kill switch (file or dashboard chat command).
- **Observability:** a web dashboard shows positions, PnL, and the full
  decision log; a chat box answers PnL/status questions from agent state.

## How we built it

Node.js + ethers v6, no framework dependencies beyond ethers. Contracts were
located and verified on the testnet explorer (Blockscout): SwapRouter02
`0x46cBccE3c74E95d1761435d52B0b9Abc9e2FEAC0`, WHSK
`0xCA8aAceEC5Db1e91B9Ed3a344bA026c4a2B3ebF6`, USDT
`0xbE6cAD380f232d848C788d2d7D65DC9A50d2eCC3`. The strategy and risk modules are
pure, deterministic functions, which makes every decision reproducible and
unit-testable.

## Verification

- 14/14 unit tests pass (strategy, signal, risk).
- Offline dry-run verified: live CoinGecko reference price, three deviation
  scenarios produce correct BUY/SELL/HOLD decisions, real `exactInputSingle`
  calldata built with the router ABI, transaction signed locally (proof in
  `data/dryrun-proof.json`, not broadcast).
- Dashboard + chat API verified (`/api/state`, `/api/chat`).
- Faucet: 0.1 tHSK claimed to the agent wallet.
- Honest limitation: from our execution VM the chain-133 JSON-RPC endpoints
  are unreachable (egress proxy blackholes them), so the live swap broadcast
  could not be completed from that machine. `npm run verify-swap` performs
  the one real testnet swap from any machine that can reach
  `https://testnet.hsk.xyz`.

## Notes

- Testnet-only submission (chain 133). We are aware demo eligibility prefers
  a mainnet (chain 177) deployment; this entry is submitted on testnet.
- Deadline: 3 Dec 2026, 11:00 WIB.

## Links to fill at submit time

- GitHub repo: (push ~/workspace/hackathons/hskchain first)
- Demo: dashboard `npm run dashboard` → http://localhost:8741 (local)
