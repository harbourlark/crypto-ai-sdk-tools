# crypto-ai-sdk-tools

Read-only [Vercel AI SDK](https://sdk.vercel.ai/) (`ai`) toolset in TypeScript for live **Hyperliquid** perpetuals and cross-exchange crypto market data across **10 major exchanges**.

Plug `createCryptoMarketTools()` straight into `generateText()`, `streamText()`, Next.js Route Handlers, or Node.js AI agents with strict `zod` input schemas and zero exchange API keys required.

## Exported tools

| Tool | What it returns |
| --- | --- |
| `listSupportedExchanges` | All 10 supported exchanges, symbol formats, and capabilities |
| `getCrossExchangeQuotes` | Live top-of-book bid, ask, mid-price, spread (bps), and cross-venue dispersion across up to 10 exchanges |
| `getOrderBookDepth` | L2 bid/ask USD depth within a basis-point band plus estimated buy/sell slippage for a USD notional order |
| `getHyperliquidPerpSnapshot` | Hyperliquid perpetual mark/oracle/mid prices, 1h and annualised funding rates, open interest, and 24h volume |
| `getHyperliquidCandles` | Historical Hyperliquid OHLCV candlestick bars across `1m` to `1M` intervals |
| `getHyperliquidAccountSummary` | Read-only Hyperliquid perpetual account value, margin usage, withdrawable balance, and open positions for any `0x` address |

## Quick start

```bash
git clone https://github.com/harbourlark/crypto-ai-sdk-tools.git
cd crypto-ai-sdk-tools
npm install
npm run build
npm run demo
```

`npm run demo` calls the exported AI SDK tools live against public market data endpoints with no LLM key or exchange API key needed.

## Usage with Vercel AI SDK

```ts
import { generateText, stepCountIs } from "ai";
import { createCryptoMarketTools } from "crypto-ai-sdk-tools";

const { text } = await generateText({
  model, // any Vercel AI SDK model provider
  tools: createCryptoMarketTools(),
  stopWhen: stepCountIs(5),
  prompt:
    "Compare live ETH spreads across Hyperliquid, Binance, Coinbase, and Kraken, and check Hyperliquid ETH funding.",
});

console.log(text);
```

You can also import individual tools (`getHyperliquidPerpSnapshotTool`, `getCrossExchangeQuotesTool`, `getOrderBookDepthTool`, `getHyperliquidCandlesTool`, `getHyperliquidAccountSummaryTool`, `listSupportedExchangesTool`) or the underlying typed market helpers (`fetchExchangeOrderBook`, `fetchHyperliquidPerps`, `fetchHyperliquidCandles`).

## Supported exchanges and SDKs

All exchange calls are handled by typed Node.js/TypeScript SDKs from [Siebly](https://siebly.io/) ([siebly.com](https://siebly.com/), [documentation](https://docs.siebly.com/)):

| Exchange | Market format | SDK | Docs |
| --- | --- | --- | --- |
| Hyperliquid | `BTC-PERP` | [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) | [Hyperliquid SDK docs](https://docs.siebly.com/hyperliquid/) |
| Binance | `BTCUSDT` | [`binance`](https://github.com/tiagosiebler/binance) | [Docs](https://docs.siebly.com/) |
| Bybit | `BTCUSDT` | [`bybit-api`](https://github.com/tiagosiebler/bybit-api) | [Docs](https://docs.siebly.com/) |
| OKX | `BTC-USDT` | [`okx-api`](https://github.com/tiagosiebler/okx-api) | [Docs](https://docs.siebly.com/) |
| Bitget | `BTCUSDT` | [`bitget-api`](https://github.com/tiagosiebler/bitget-api) | [Docs](https://docs.siebly.com/) |
| KuCoin | `BTC-USDT` | [`kucoin-api`](https://github.com/tiagosiebler/kucoin-api) | [Docs](https://docs.siebly.com/) |
| Gate.io | `BTC_USDT` | [`gateio-api`](https://github.com/tiagosiebler/gateio-api) | [Docs](https://docs.siebly.com/) |
| Coinbase | `BTC-USD` | [`coinbase-api`](https://github.com/tiagosiebler/coinbase-api) | [Docs](https://docs.siebly.com/) |
| Kraken | `XBTUSD` | [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) | [Docs](https://docs.siebly.com/) |
| HTX | `btcusdt` | [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) | [Docs](https://docs.siebly.com/) |

## Security note for authenticated extensions

This package is read-only and uses public endpoints only. If you extend it with authenticated account or order-placement tools using exchange API keys, always enforce strict IP whitelists on your exchange API keys and grant only the minimum permissions required for the exact endpoints your agent calls.

## License

MIT
