/**
 * Resolve Hyperliquid symbols with the AI SDK tools and print the market each one maps to.
 *
 *   npx tsx examples/hyperliquid-symbols.ts
 *
 * Uses public mainnet data only; no API key or LLM key is needed.
 */
import { createCryptoMarketTools } from "crypto-ai-sdk-tools";

const toolContext = { toolCallId: "hyperliquid-symbols", messages: [], context: {} };

async function runTool<T>(
  toolDef: { execute?: unknown },
  input: unknown,
): Promise<T> {
  const execute = toolDef.execute as (
    input: unknown,
    context: typeof toolContext,
  ) => Promise<T>;
  return execute(input, toolContext);
}

interface DepthResult {
  summary: { market: string; midPrice: number; spreadBps: number };
}

interface CandleResult {
  coin: string;
  count: number;
  candles: Array<{ close: number }>;
}

interface SnapshotResult {
  count: number;
  markets: Array<{ coin: string; fundingRateAnnualisedPct: number; dayNotionalVolumeUsd: number }>;
}

const symbols = ["kPEPE", "KPEPE", "PURR/USDC", "HYPE/USDC", "xyz:TSLA", "XYZ:TSLA", "BTC-PERP"];

async function main(): Promise<void> {
  const tools = createCryptoMarketTools();

  console.log("Order book depth on Hyperliquid");
  for (const symbol of symbols) {
    const res = await runTool<DepthResult>(tools.getOrderBookDepth, {
      exchange: "hyperliquid",
      symbol,
    });
    console.log(
      `  ${symbol.padEnd(10)} -> ${res.summary.market.padEnd(14)} mid ${res.summary.midPrice} spread ${res.summary.spreadBps} bps`,
    );
  }

  console.log("\nCandles (1h, last 3)");
  for (const coin of ["kpepe", "HYPE/USDC", "xyz:TSLA"]) {
    const res = await runTool<CandleResult>(tools.getHyperliquidCandles, {
      coin,
      interval: "1h",
      limit: 3,
    });
    const last = res.candles[res.candles.length - 1];
    console.log(`  ${coin.padEnd(10)} -> ${res.coin.padEnd(14)} ${res.count} bars, last close ${last?.close ?? "n/a"}`);
  }

  console.log("\nPerpetual snapshot for kPEPE, xyz:TSLA and BTC");
  const snap = await runTool<SnapshotResult>(tools.getHyperliquidPerpSnapshot, {
    coins: ["kPEPE", "xyz:TSLA", "BTC"],
    limit: 5,
  });
  for (const m of snap.markets) {
    console.log(
      `  ${m.coin.padEnd(10)} funding ${m.fundingRateAnnualisedPct}% annualised, 24h volume $${m.dayNotionalVolumeUsd}`,
    );
  }

  const all = await runTool<SnapshotResult>(tools.getHyperliquidPerpSnapshot, { limit: 50 });
  const hip3 = all.markets.filter((m) => m.coin.includes(":")).length;
  console.log(`\nTop 50 perpetuals by 24h volume include ${hip3} HIP-3 markets.`);

  try {
    await runTool(tools.getOrderBookDepth, { exchange: "hyperliquid", symbol: "NOTACOIN" });
  } catch (err) {
    console.log(`\nUnknown symbol message: ${err instanceof Error ? err.message : String(err)}`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
