# UniswapTryouts — a first real swap on Sepolia

A tiny learning sandbox that does a full **USDC → USDT** swap on the **Sepolia** testnet
through the **Uniswap Trading API**, so you can watch each step of the real flow:

```
/quote  →  /check_approval  →  (sign Permit2 if needed)  →  /swap  →  broadcast
```

It is intentionally simple and verbose — every request and response is printed.

> ⚠️ Testnet only. Use a **throwaway, empty wallet**. Never a wallet with real funds.

---

## 1. Install

```bash
cd UniswapTryouts
npm install
```

## 2. Get your 3 credentials

| Secret | Where |
|---|---|
| `RPC_URL` | Alchemy → https://dashboard.alchemy.com → app with network = **Ethereum Sepolia** → copy the HTTPS URL |
| `PRIVATE_KEY` | A **fresh, empty, testnet-only** wallet (MetaMask → add account, export key). Never a real one. |
| `UNISWAP_API_KEY` | https://developers.uniswap.org/dashboard → create a key |

## 3. Configure secrets

```bash
cp .env.example .env
# then edit .env and paste in the 3 values
```

`.env` is gitignored — it must never be committed.

## 4. Set the token addresses

Open `swap.ts` and fill in `TOKEN_IN.address` and `TOKEN_OUT.address` with the **exact**
Sepolia USDC / USDT addresses you hold (the ones from your faucet). These must match a
Uniswap pool or `/quote` will return **no route**.

## 5. Fund the throwaway wallet

- **Sepolia ETH** (for gas) — any Sepolia faucet.
- A little **USDC** — from your faucet of choice (this is `TOKEN_IN`).

## 6. Run

```bash
npm run swap
```

---

## What to expect

- **If a USDC/USDT pool exists:** you'll see a quote, maybe a Permit2 signature, a `/swap`
  response, and finally a **Sepolia Etherscan link** to the confirmed swap. 🎉
- **If it 404s with "no route":** that's the known risk for USDC→USDT on a thin testnet.
  The script prints what to do — the easiest fix is switching the pair at the top of
  `swap.ts` to **WETH → USDC**, which reliably has liquidity on Sepolia.

## Notes

- This script only handles the **classic AMM** path (`/swap`). If `/quote` returns a
  UniswapX route (`DUTCH_V2` / `DUTCH_V3` / `PRIORITY`), it stops — that path uses `/order`.
- `USDC`/`USDT` use **6 decimals**, not 18. That's already set in the config.
