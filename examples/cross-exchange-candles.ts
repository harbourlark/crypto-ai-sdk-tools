import { compareCrossExchangeCandlesTool, getExchangeCandlesTool } from "crypto-ai-sdk-tools";

const context = { toolCallId: "candles-example", messages: [], context: {} };

const comparison = await compareCrossExchangeCandlesTool.execute!(
  { symbol: "BTC", interval: "1d", limit: 7, closedOnly: true, includeCandles: false },
  context,
);
console.log(JSON.stringify(comparison, null, 2));

const hyperliquid = await getExchangeCandlesTool.execute!(
  { exchange: "hyperliquid", symbol: "xyz:TSLA", interval: "1h", limit: 5, closedOnly: true },
  context,
);
console.log(JSON.stringify(hyperliquid, null, 2));
