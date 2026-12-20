import { streamText, stepCountIs } from "ai";
import { createCryptoMarketTools } from "../src/index.js";

/**
 * Example Next.js App Router handler (app/api/crypto-agent/route.ts).
 * Pass any Vercel AI SDK model provider (OpenAI, Anthropic, Google, etc.).
 */
export async function handleCryptoAgentRequest(
  model: Parameters<typeof streamText>[0]["model"],
  prompt: string,
) {
  const result = streamText({
    model,
    tools: createCryptoMarketTools({
      exchanges: ["hyperliquid", "binance", "bybit", "okx", "coinbase", "kraken"],
      timeoutMs: 8_000,
    }),
    stopWhen: stepCountIs(5),
    system:
      "You are a factual crypto market data assistant. Always cite the exact exchange, symbol, and timestamp returned by tools.",
    prompt,
  });

  return result.toTextStreamResponse();
}
