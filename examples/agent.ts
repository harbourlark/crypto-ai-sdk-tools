import { generateText, stepCountIs } from "ai";
import { createCryptoMarketTools } from "../src/index.js";

/**
 * Example: wire createCryptoMarketTools() into Vercel AI SDK generateText().
 * Install any AI SDK provider (e.g. @ai-sdk/openai or @ai-sdk/anthropic)
 * and pass its model instance below.
 */
export async function askMarketAgent(model: Parameters<typeof generateText>[0]["model"]) {
  const result = await generateText({
    model,
    tools: createCryptoMarketTools(),
    stopWhen: stepCountIs(5),
    prompt:
      "Compare live BTC top-of-book spreads across Hyperliquid, Binance, Bybit, OKX, and Coinbase, and report the current Hyperliquid BTC funding rate.",
  });

  return result.text;
}
