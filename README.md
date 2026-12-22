# crypto-ai-sdk-tools

[![npm version](https://img.shields.io/npm/v/crypto-ai-sdk-tools)](https://www.npmjs.com/package/crypto-ai-sdk-tools)
[![CI](https://github.com/harbourlark/crypto-ai-sdk-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/harbourlark/crypto-ai-sdk-tools/actions/workflows/ci.yml)
[![Node.js >=20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Read-only [Vercel AI SDK](https://sdk.vercel.ai/) (`ai`) toolset in TypeScript for live **Hyperliquid** perpetuals and cross-exchange crypto market data across **10 major exchanges**.

Pass `createCryptoMarketTools()` into `generateText()`, `streamText()`, Next.js Route Handlers, or Node.js AI agents with strict `zod` input schemas, per-exchange timeouts, lazy SDK client reuse, and zero exchange API keys required.

## Install

```bash
npm install crypto-ai-sdk-tools ai zod
```

## Architecture

```text
  Vercel AI SDK (generateText / streamText / Next.js Route Handler)
                            |
                            v
               createCryptoMarketTools(options?)
       +---------------------------------------------------+
       | 8 Zod-validated read-only market data tools       |
       | - listSupportedExchanges                          |
       | - getCrossExchangeQuotes (deduped, parallel)      |
       | - getOrderBookDepth (band depth + slippage)       |
       | - compareOrderBookDepth (cross-venue ranking)     |
       | - getHyperliquidPerpSnapshot                      |
       | - getHyperliquidFundingRates (positive/negative)  |
       | - getHyperliquidCandles                           |
       | - getHyperliquidAccountSummary                    |
       +---------------------------------------------------+
                            |
                            v
         10 Typed Siebly Exchange SDKs (lazy singletons)
   Hyperliquid | Binance | Bybit | OKX | Bitget | KuCoin
              Gate.io | Coinbase | Kraken | HTX
```

## Quick start from source

```bash
git clone https://github.com/harbourlark/crypto-ai-sdk-tools.git
cd crypto-ai-sdk-tools
npm install
npm run build
npm test
npm run demo
```

- `npm test` runs the deterministic `node:test` unit test suite covering symbol normalisation, quote/depth math, venue ranking, funding ranking, and Zod schema validation.
- `npm run demo` calls the exported AI SDK tools live against public mainnet endpoints with no LLM key or exchange API key needed.
- `npm run smoke` runs a 10-check live mainnet verification suite across all 8 tools and custom options.

## Usage with Vercel AI SDK

### Basic `generateText()` agent

```ts
import { generateText, stepCountIs } from "ai";
import { createCryptoMarketTools } from "crypto-ai-sdk-tools";

const { text } = await generateText({
  model, // any Vercel AI SDK model provider (OpenAI, Anthropic, Google, etc.)
  tools: createCryptoMarketTools(),
  stopWhen: stepCountIs(5),
  prompt:
    "Compare live BTC execution slippage for a $50,000 order across Hyperliquid, Binance, Coinbase, and Kraken, and list the top 5 Hyperliquid funding rates.",
});

console.log(text);
```

### Scoped exchanges and custom timeouts

```ts
import { streamText, stepCountIs } from "ai";
import { createCryptoMarketTools } from "crypto-ai-sdk-tools";

const tools = createCryptoMarketTools({
  exchanges: ["hyperliquid", "binance", "bybit", "okx", "coinbase", "kraken"],
  timeoutMs: 8_000,
});

const result = streamText({
  model,
  tools,
  stopWhen: stepCountIs(5),
  prompt: "Check BTC order book depth on Hyperliquid for a $50,000 order and compare spreads.",
});
```

See [`examples/agent.ts`](./examples/agent.ts) and [`examples/nextjs-route.ts`](./examples/nextjs-route.ts) for complete runnable patterns.

### Individual tools and typed helpers

You can import single tools (`getHyperliquidPerpSnapshotTool`, `getHyperliquidFundingRatesTool`, `getCrossExchangeQuotesTool`, `getOrderBookDepthTool`, `compareOrderBookDepthTool`, `getHyperliquidCandlesTool`, `getHyperliquidAccountSummaryTool`, `listSupportedExchangesTool`) or the underlying typed market helpers (`fetchExchangeOrderBook`, `fetchHyperliquidPerps`, `fetchHyperliquidCandles`, `fetchHyperliquidAccountSummary`, `bookToQuote`, `summarizeDepth`, `rankDepthComparison`, `rankHyperliquidFunding`).

## Tool reference

| Tool | Inputs | Returns |
| --- | --- | --- |
| `listSupportedExchanges` | `{}` | Count, configured default exchanges, and descriptors for all 10 exchanges |
| `getCrossExchangeQuotes` | `symbol` (default `"BTC"`), optional `exchanges[]` (deduplicated) | Sorted top-of-book bid, ask, mid-price, spread (bps), cross-venue dispersion (bps), and per-exchange errors |
| `getOrderBookDepth` | `exchange` (default `"hyperliquid"`), `symbol`, `bandBps` (default `10`), `notionalUsd` (default `25000`), `depth` (default `50`) | Bid/ask USD depth inside the bps band, estimated buy/sell slippage (bps) for the notional size, loaded levels, and latency |
| `compareOrderBookDepth` | `symbol` (default `"BTC"`), optional `exchanges[]`, `bandBps` (default `10`), `notionalUsd` (default `25000`), `depth` (default `50`) | Parallel cross-venue L2 depth and slippage comparison with `bestBuyVenue`, `bestSellVenue`, `deepestVenue`, ranked venue summaries, and errors |
| `getHyperliquidPerpSnapshot` | Optional `coins[]`, `limit` (1 to 50, default `10`) | Mark, oracle, and mid prices, 1h and annualised funding rates, open interest, and 24h notional volume sorted by volume |
| `getHyperliquidFundingRates` | `limit` (1 to 25, default `5`), `minDayVolumeUsd` (default `1000000`) | Top positive and most negative Hyperliquid perp funding markets above the 24h volume filter |
| `getHyperliquidCandles` | `coin` (default `"BTC"`), `interval` (`1m` to `1M`, default `"1h"`), `limit` (1 to 200, default `24`) | Normalised ISO-timestamped OHLCV bars and trade counts |
| `getHyperliquidAccountSummary` | `address` (42-character `0x` wallet address) | Account value, notional position value, margin used, withdrawable balance, and open positions |

## Supported exchanges and Siebly SDKs

All exchange requests run through typed Node.js/TypeScript SDKs maintained by [Siebly](https://siebly.io/) ([siebly.com](https://siebly.com/) | [docs.siebly.com](https://docs.siebly.com/)). No exchange URLs or raw `fetch` calls are hardcoded in this package.

| Exchange | Market format | Siebly SDK | Docs |
| --- | --- | --- | --- |
| Hyperliquid | `BTC-PERP` | [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) | [Hyperliquid SDK docs](https://docs.siebly.com/hyperliquid/) |
| Binance | `BTCUSDT` | [`binance`](https://github.com/sieblyio/binance) | [docs.siebly.com/binance/](https://docs.siebly.com/binance/) |
| Bybit | `BTCUSDT` | [`bybit-api`](https://github.com/sieblyio/bybit-api) | [docs.siebly.com/bybit/](https://docs.siebly.com/bybit/) |
| OKX | `BTC-USDT` | [`okx-api`](https://github.com/sieblyio/okx-api) | [docs.siebly.com/okx/](https://docs.siebly.com/okx/) |
| Bitget | `BTCUSDT` | [`bitget-api`](https://github.com/sieblyio/bitget-api) | [docs.siebly.com/bitget/](https://docs.siebly.com/bitget/) |
| KuCoin | `BTC-USDT` | [`kucoin-api`](https://github.com/sieblyio/kucoin-api) | [docs.siebly.com/kucoin/](https://docs.siebly.com/kucoin/) |
| Gate.io | `BTC_USDT` | [`gateio-api`](https://github.com/sieblyio/gateio-api) | [docs.siebly.com/gateio/](https://docs.siebly.com/gateio/) |
| Coinbase | `BTC-USD` | [`coinbase-api`](https://github.com/sieblyio/coinbase-api) | [docs.siebly.com/coinbase/](https://docs.siebly.com/coinbase/) |
| Kraken | `XBTUSD` | [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) | [docs.siebly.com/kraken/](https://docs.siebly.com/kraken/) |
| HTX | `btcusdt` | [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx/](https://docs.siebly.com/htx/) |

## Security guidance

This package is strictly read-only and uses public market data endpoints only.

If you extend this toolset with authenticated account or order-placement tools:
- Enforce strict IP whitelists on every exchange API key.
- Grant only the minimum permissions needed for the exact endpoints your agent calls (never enable withdrawal permissions).
- On Hyperliquid, use a dedicated API wallet rather than your main signing key, and keep keys in server-side environment variables only.

See [`SECURITY.md`](./SECURITY.md) for reporting details.

## Troubleshooting

- **One exchange fails in `getCrossExchangeQuotes` or `compareOrderBookDepth`**: Some exchanges apply regional IP restrictions on public endpoints (for example, Binance or Bybit from certain cloud regions). Both tools use `Promise.allSettled` so unaffected exchanges still return live data, and failed venues are reported in `errors[]`. Pass `createCryptoMarketTools({ exchanges: [...] })` to limit queries to venues reachable from your host.
- **Timeouts on slow hosts**: Increase or decrease `timeoutMs` in `createCryptoMarketTools({ timeoutMs: 15_000 })`. Default is `10_000` ms per exchange call.
- **Null slippage in `getOrderBookDepth` or `compareOrderBookDepth`**: `buySlippageBps` or `sellSlippageBps` returns `null` when the requested `notionalUsd` exceeds the total USD liquidity available in the loaded order book levels. Increase `depth` (up to `200`) or lower `notionalUsd`.

## Related tools

- [`hyperliquid-api-mcp`](https://github.com/harbourlark/hyperliquid-api-mcp): Model Context Protocol server for Hyperliquid perpetuals
- [`crypto-exchange-mcp-server`](https://github.com/harbourlark/crypto-exchange-mcp-server): Unified MCP server across all 10 active Siebly SDKs
- [`perp-funding-radar`](https://github.com/harbourlark/perp-funding-radar): Cross-exchange perpetual funding rate CLI and library
- [`hyperliquid-ws-stream`](https://github.com/harbourlark/hyperliquid-ws-stream): Real-time Hyperliquid WebSocket CLI and AsyncGenerator stream
- [`tradingview-crypto-webhook`](https://github.com/harbourlark/tradingview-crypto-webhook): 10-exchange TradingView webhook server built on Siebly SDKs
