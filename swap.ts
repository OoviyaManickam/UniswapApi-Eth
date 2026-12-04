/**
 * swap.ts — a SIMPLE, heavily-commented USDC -> USDT swap on Sepolia
 * using the Uniswap Trading API.
 *
 * This is a LEARNING script. It is deliberately linear and verbose:
 * every step prints what it sent and what came back, so you can SEE the
 * request/response shapes we studied (quote, permitData, swap tx, etc.).
 *
 * The full flow, exactly as in the docs:
 *   /quote  ->  /check_approval  ->  (sign Permit2 if needed)  ->  /swap  ->  broadcast
 *
 * SAFETY: the private key is read ONLY from .env (which is gitignored).
 * Use a throwaway, empty, testnet-only wallet. Never a real one.
 */

import "dotenv/config";
import axios from "axios";
import { ethers } from "ethers";

// ---------------------------------------------------------------------------
// 0. CONFIG — edit these to change the experiment
// ---------------------------------------------------------------------------

const API_URL = "https://trade-api.gateway.uniswap.org/v1";
const SEPOLIA_CHAIN_ID = 11155111;

// >>> TOKEN ADDRESSES <<<
// These MUST be the exact tokens that have a Uniswap pool on Sepolia AND that
// your wallet actually holds. If these are wrong, /quote returns "no route".
// Fill these in from whatever faucet you used. (Placeholders for now.)
const TOKEN_IN = {
  symbol: "USDC",
  address: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", // Circle official Sepolia USDC
  decimals: 6, // USDC is 6 decimals (NOT 18 like ETH/WETH)
};
const TOKEN_OUT = {
  symbol: "WETH",
  address: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14", // canonical Sepolia WETH
  decimals: 18, // WETH is 18 decimals
};

// How much of TOKEN_IN to swap. Kept tiny for a first run.
// "1" means 1 USDC. It gets converted to the raw integer amount below.
const HUMAN_AMOUNT_IN = "1";

// Max slippage as a percent. 0.5 = 0.5%.
const SLIPPAGE_TOLERANCE = 0.5;

// ---------------------------------------------------------------------------
// 1. SETUP — load secrets, connect wallet + provider
// ---------------------------------------------------------------------------

const { RPC_URL, PRIVATE_KEY, UNISWAP_API_KEY } = process.env;

if (!RPC_URL || !PRIVATE_KEY || !UNISWAP_API_KEY) {
  console.error(
    "❌ Missing env vars. Copy .env.example to .env and fill in RPC_URL, PRIVATE_KEY, UNISWAP_API_KEY."
  );
  process.exit(1);
}

// The provider talks to the chain (read state, broadcast txs).
const provider = new ethers.JsonRpcProvider(RPC_URL);
// The wallet signs messages and transactions with your private key.
const wallet = new ethers.Wallet(PRIVATE_KEY, provider);

// Every Uniswap API call needs these headers.
const headers = {
  "x-api-key": UNISWAP_API_KEY,
  "Content-Type": "application/json",
  Accept: "application/json",
};

// Convert "1" USDC -> "1000000" (raw units), since the API wants the integer amount.
const amountRaw = ethers.parseUnits(HUMAN_AMOUNT_IN, TOKEN_IN.decimals).toString();

// Small helper to pretty-print JSON.
const show = (label: string, obj: unknown) =>
  console.log(`\n${label}:\n` + JSON.stringify(obj, null, 2));

// ---------------------------------------------------------------------------
// MAIN
// ---------------------------------------------------------------------------

async function main() {
  console.log("🔑 Wallet address:", wallet.address);
  console.log(
    `🔁 Swapping ${HUMAN_AMOUNT_IN} ${TOKEN_IN.symbol} -> ${TOKEN_OUT.symbol} on Sepolia`
  );
  console.log(`   amount (raw units): ${amountRaw}`);

  // -------------------------------------------------------------------------
  // STEP 1 — /quote : ask for a price + route. Moves no money.
  //   This is also our "does a route even exist?" probe for USDC->USDT.
  // -------------------------------------------------------------------------
  const quoteRequest = {
    type: "EXACT_INPUT", // we specify how much we PUT IN
    amount: amountRaw,
    tokenInChainId: SEPOLIA_CHAIN_ID,
    tokenOutChainId: SEPOLIA_CHAIN_ID,
    tokenIn: TOKEN_IN.address,
    tokenOut: TOKEN_OUT.address,
    swapper: wallet.address,
    slippageTolerance: SLIPPAGE_TOLERANCE,
  };
  show("➡️  /quote request", quoteRequest);

  let quoteResponse;
  try {
    const res = await axios.post(`${API_URL}/quote`, quoteRequest, { headers });
    quoteResponse = res.data;
  } catch (err: any) {
    // The MOST LIKELY outcome for USDC->USDT on a thin testnet: no route.
    const status = err.response?.status;
    const body = err.response?.data;
    console.error(`\n❌ /quote failed (HTTP ${status}).`);
    show("   error body", body);
    if (status === 404) {
      console.error(
        "\n👉 A 404 here usually means NO ROUTE / no liquidity for this pair on Sepolia.\n" +
          "   This is the expected risk we discussed for USDC->USDT.\n" +
          "   Fixes to try:\n" +
          "   - Double-check TOKEN_IN / TOKEN_OUT are the exact addresses WITH a pool.\n" +
          "   - Switch the pair to WETH -> USDC (reliably has liquidity on Sepolia)."
      );
    }
    process.exit(1);
  }

  show("⬅️  /quote response", quoteResponse);
  const routing = quoteResponse.routing;
  const quote = quoteResponse.quote;
  const permitData = quoteResponse.permitData; // may be null
  console.log(`\nℹ️  routing = ${routing}`);
  console.log(`ℹ️  permitData present? ${permitData ? "YES (must sign)" : "no"}`);

  // This learning script only handles the "classic AMM swap" path (/swap).
  // UniswapX routes (DUTCH_V2/DUTCH_V3/PRIORITY) would go to /order instead.
  if (!["CLASSIC", "WRAP", "UNWRAP", "BRIDGE"].includes(routing)) {
    console.log(
      `\n⚠️  routing is "${routing}" — that's a UniswapX (/order) path, which this simple script doesn't cover. Stopping here.`
    );
    process.exit(0);
  }

  // -------------------------------------------------------------------------
  // STEP 2 — /check_approval : have we approved Permit2 to spend TOKEN_IN?
  //   If not, the API returns an approval transaction for us to sign + send.
  // -------------------------------------------------------------------------
  const approvalRequest = {
    walletAddress: wallet.address,
    amount: amountRaw,
    token: TOKEN_IN.address,
    chainId: SEPOLIA_CHAIN_ID,
  };
  show("➡️  /check_approval request", approvalRequest);

  const approvalRes = await axios.post(`${API_URL}/check_approval`, approvalRequest, {
    headers,
  });
  show("⬅️  /check_approval response", approvalRes.data);

  // If the response contains an `approval` tx, we must send it first.
  const approvalTx = approvalRes.data?.approval;
  if (approvalTx) {
    console.log("\n✍️  Approval needed — signing & sending the approval transaction...");
    const sentApproval = await wallet.sendTransaction(approvalTx);
    console.log("   approval tx hash:", sentApproval.hash);
    console.log("   waiting for confirmation...");
    await sentApproval.wait();
    console.log("   ✅ approval confirmed");
  } else {
    console.log("\n✅ No approval needed (already approved Permit2 for this token).");
  }

  // -------------------------------------------------------------------------
  // STEP 3 — sign the Permit2 message IF the quote returned permitData.
  //   This is an OFF-CHAIN signature (free, no gas). Not a transaction.
  // -------------------------------------------------------------------------
  let signature: string | undefined;
  if (permitData) {
    console.log("\n✍️  Signing the Permit2 message (EIP-712, off-chain)...");
    // ethers v6: signTypedData(domain, types, value)
    signature = await wallet.signTypedData(
      permitData.domain,
      permitData.types,
      permitData.values
    );
    console.log("   signature:", signature);
  } else {
    console.log("\nℹ️  No permitData in quote — nothing to sign at this step.");
  }

  // -------------------------------------------------------------------------
  // STEP 4 — /swap : turn the quote (+ permit signature) into a ready tx.
  // -------------------------------------------------------------------------
  const swapRequest: Record<string, unknown> = { quote };
  if (permitData && signature) {
    swapRequest.permitData = permitData;
    swapRequest.signature = signature;
  }
  show("➡️  /swap request (quote omitted for brevity in logs is fine)", {
    ...swapRequest,
    quote: "<quote object from step 1>",
  });

  const swapRes = await axios.post(`${API_URL}/swap`, swapRequest, { headers });
  show("⬅️  /swap response", swapRes.data);

  const swapTx = swapRes.data?.swap;
  if (!swapTx || !swapTx.data) {
    console.error("❌ /swap did not return a valid transaction (missing `swap.data`).");
    process.exit(1);
  }

  // -------------------------------------------------------------------------
  // STEP 5 — sign + broadcast the swap transaction. THIS moves funds.
  // -------------------------------------------------------------------------
  console.log("\n🚀 Broadcasting the swap transaction...");
  const sentSwap = await wallet.sendTransaction(swapTx);
  console.log("   swap tx hash:", sentSwap.hash);
  console.log("   🔗 https://sepolia.etherscan.io/tx/" + sentSwap.hash);
  console.log("   waiting for confirmation...");
  const receipt = await sentSwap.wait();
  console.log(`\n✅ DONE — swap confirmed in block ${receipt?.blockNumber}.`);
}

main().catch((err) => {
  console.error("\n💥 Unexpected error:", err?.message ?? err);
  process.exit(1);
});
