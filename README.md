# crypto-ai-sdk-tools

[![npm version](https://img.shields.io/npm/v/crypto-ai-sdk-tools)](https://www.npmjs.com/package/crypto-ai-sdk-tools)
[![CI](https://github.com/harbourlark/crypto-ai-sdk-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/harbourlark/crypto-ai-sdk-tools/actions/workflows/ci.yml)
[![Node.js >=20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

Read-only [Vercel AI SDK](https://sdk.vercel.ai/) (`ai`) toolset in TypeScript for live **Hyperliquid** perpetuals and cross-exchange crypto market data across **10 major exchanges**.

Pass `createCryptoMarketTools()` into `generateText()`, `streamText()`, Next.js Route Handlers, or Node.js AI agents with strict `zod` input schemas, per-exchange timeouts, lazy SDK client reuse, and zero exchange API keys required. The package targets AI SDK 7 (`ai` `^7.1.15`), so it drops straight into a crypto exchange API AI agent, and its Hyperliquid tools suit a Hyperliquid AI agent that needs funding, open interest, candles, and account state.

## Install

```bash
npm install crypto-ai-sdk-tools ai zod
```

`crypto-ai-sdk-tools` on npm is published from this repository (current release 0.2.0). To work from source instead, clone the repository as shown below and import from `./dist/index.js`.

## Architecture

```text
  Vercel AI SDK (generateText / streamText / Next.js Route Handler)
                            |
                            v
               createCryptoMarketTools(options?)
       +---------------------------------------------------+
       | 10 Zod-validated read-only market data tools      |
       | - listSupportedExchanges                          |
       | - getCrossExchangeQuotes (deduped, parallel)      |
       | - getOrderBookDepth (band depth + slippage)       |
       | - compareOrderBookDepth (cross-venue ranking)     |
       | - getHyperliquidPerpSnapshot                      |
       | - getHyperliquidFundingRates (positive/negative)  |
       | - getHyperliquidCandles                           |
       | - getHyperliquidAccountSummary                    |
       | - getExchangeCandles (any of 10 exchanges)        |
       | - compareCrossExchangeCandles (UTC-aligned)       |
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
- `npm run smoke` runs an 11-check live mainnet verification suite across all 10 tools and custom options.

## Usage with Vercel AI SDK

### Basic `generateText()` agent

```ts
import { generateText, isStepCount } from "ai";
import { createCryptoMarketTools } from "crypto-ai-sdk-tools";

const { text } = await generateText({
  model, // any Vercel AI SDK model provider (OpenAI, Anthropic, Google, etc.)
  tools: createCryptoMarketTools(),
  stopWhen: isStepCount(5),
  prompt:
    "Compare live BTC execution slippage for a $50,000 order across Hyperliquid, Binance, Coinbase, and Kraken, and list the top 5 Hyperliquid funding rates.",
});

console.log(text);
```

### Scoped exchanges and custom timeouts

```ts
import { streamText, isStepCount } from "ai";
import { createCryptoMarketTools } from "crypto-ai-sdk-tools";

const tools = createCryptoMarketTools({
  exchanges: ["hyperliquid", "binance", "bybit", "okx", "coinbase", "kraken"],
  timeoutMs: 8_000,
});

const result = streamText({
  model,
  tools,
  stopWhen: isStepCount(5),
  prompt: "Check BTC order book depth on Hyperliquid for a $50,000 order and compare spreads.",
});
```

Both snippets use the AI SDK 7 multi-step loop: the model calls tools, reads the results, and continues until it writes a final answer or reaches `isStepCount(5)`. `stepCountIs` is still exported as an alias of `isStepCount`.

See [`examples/agent.ts`](./examples/agent.ts) and [`examples/nextjs-route.ts`](./examples/nextjs-route.ts) for complete runnable patterns.

### Individual tools and typed helpers

You can import single tools (`getHyperliquidPerpSnapshotTool`, `getHyperliquidFundingRatesTool`, `getCrossExchangeQuotesTool`, `getOrderBookDepthTool`, `compareOrderBookDepthTool`, `getHyperliquidCandlesTool`, `getHyperliquidAccountSummaryTool`, `listSupportedExchangesTool`, `getExchangeCandlesTool`, `compareCrossExchangeCandlesTool`) or the underlying typed market helpers (`fetchExchangeOrderBook`, `fetchHyperliquidPerps`, `fetchHyperliquidCandles`, `fetchHyperliquidAccountSummary`, `fetchExchangeCandles`, `compareCrossExchangeCandles`, `bookToQuote`, `summarizeDepth`, `rankDepthComparison`, `rankHyperliquidFunding`).

The standalone `*Tool` exports are built with default options (all 10 exchanges, 10,000 ms timeout). Call `createCryptoMarketTools({ exchanges, timeoutMs })` when you need custom options.

To run one tool outside a model loop, for example in a script or a test, call `execute` with the parsed input and a tool call context:

```ts
import { getHyperliquidPerpSnapshotTool } from "crypto-ai-sdk-tools";

const snapshot = await getHyperliquidPerpSnapshotTool.execute!(
  { coins: ["HYPE"], limit: 1 },
  { toolCallId: "manual-check", messages: [], context: {} },
);
console.log(snapshot);
```

## Tool reference

Every tool is created with the AI SDK `tool()` helper and a Zod `inputSchema`. Inputs marked with a default can be omitted. `symbol` and `coin` accept a base asset (`BTC`) or a common pair form (`btc-usdt`, `ETH/USDC`, `SOL_PERP`). On the nine spot exchanges the trailing `USDT`, `USDC`, `USD`, or `PERP` suffix is stripped and the result is upper-cased, then mapped to the venue market format listed in the exchange table below. On Hyperliquid the symbol is resolved through the `@siebly/hyperliquid-api` `resolveAsset()` helper, so mixed-case perpetuals, spot pairs, spot indexes and HIP-3 builder markets reach the market the name refers to (see [Hyperliquid symbols](#hyperliquid-symbols)).

### `listSupportedExchanges`

- **Input**: `{}`
- **Output**: `count`, `defaultExchanges` (the configured default subset), and `exchanges[]` descriptors with `id`, `name`, `marketFormat`, `sdk`, and `capabilities`.

### `getCrossExchangeQuotes`

- **Input**: `symbol` (string, default `"BTC"`), `exchanges` (optional array of exchange ids, duplicates removed).
- **Output**: `symbol`, `queriedExchanges`, `succeededCount`, `crossVenueDispersionBps` (gap between the highest and lowest mid-price, in bps, or `null`), `quotes[]` sorted by `spreadBps` ascending (`exchange`, `market`, `bestBid`, `bestAsk`, `midPrice`, `spreadBps`, `latencyMs`), and `errors[]` (`exchange`, `error`).

### `getOrderBookDepth`

- **Input**: `exchange` (default `"hyperliquid"`), `symbol` (default `"BTC"`), `bandBps` (positive, max 500, default 10), `notionalUsd` (positive, default 25,000), `depth` (integer 10 to 200, default 50).
- **Output**: `bandBps`, `notionalUsd`, and `summary` with `bestBid`, `bestAsk`, `midPrice`, `spreadBps`, `bidDepthWithinBpsUsd`, `askDepthWithinBpsUsd`, `buySlippageBps`, `sellSlippageBps`, `levelsLoaded`, and `latencyMs`.
- Slippage is the difference between the volume-weighted average fill price for `notionalUsd` and the mid-price, in bps. It is `null` when the loaded levels cannot fill that size.

### `compareOrderBookDepth`

- **Input**: `symbol` (default `"BTC"`), `exchanges` (optional array), `bandBps` (default 10), `notionalUsd` (default 25,000), `depth` (default 50).
- **Output**: `symbol`, `bandBps`, `notionalUsd`, `queriedExchanges`, `succeededCount`, `bestBuyVenue`, `bestSellVenue`, `deepestVenue`, `venues[]` (depth summaries sorted by lowest average buy/sell slippage, ties broken by band depth), and `errors[]`.

### `getHyperliquidPerpSnapshot`

- **Input**: `coins` (optional string array), `limit` (integer 1 to 50, default 10).
- **Output**: `exchange: "hyperliquid"`, `count`, and `markets[]` sorted by 24h notional volume: `coin`, `midPrice`, `markPrice`, `oraclePrice`, `fundingRate1h`, `fundingRateAnnualisedPct`, `openInterest` (base units), `dayNotionalVolumeUsd`.
- When `coins` lists more markets than `limit`, the result is cut to `limit` rows.

### `getHyperliquidFundingRates`

- **Input**: `limit` (integer 1 to 25, default 5), `minDayVolumeUsd` (minimum 0, default 1,000,000).
- **Output**: `exchange`, `totalEligibleMarkets`, `minDayVolumeUsd`, `highestPositive[]`, and `mostNegative[]`, each holding perp snapshot rows ranked by `fundingRate1h`.

### `getHyperliquidCandles`

- **Input**: `coin` (default `"BTC"`), `interval` (one of `1m`, `3m`, `5m`, `15m`, `30m`, `1h`, `2h`, `4h`, `8h`, `12h`, `1d`, `3d`, `1w`, `1M`; default `"1h"`), `limit` (integer 1 to 200, default 24).
- **Output**: `exchange`, `coin`, `interval`, `count`, and `candles[]` with `openTimeIso`, `closeTimeIso`, `open`, `high`, `low`, `close`, `volume`, and `trades`, oldest first. The last bar is the candle still in progress.

### `getExchangeCandles` and `compareCrossExchangeCandles`

These two tools are available when building from source and will be included in the next npm release.

- **Input**: `symbol` (default `"BTC"`), `interval` (one of `1m`, `5m`, `15m`, `1h`, `4h`, `1d`; default `"1h"`), `limit` (integer 1 to 100, default 24), and `closedOnly` (default `true`). Set `closedOnly` to `false` to include the current unfinished candle.
- `getExchangeCandles` also takes `exchange` (default `"hyperliquid"`). It returns the market, quote currency, UTC window, `candles[]` oldest first, `count`, `missingCandles`, and a `summary`.
- `compareCrossExchangeCandles` takes an optional `exchanges` array and respects the default exchanges passed to `createCryptoMarketTools()`. It returns `venues[]` with the same summaries and an `errors[]` entry for each failed exchange. Set `includeCandles` to `true` to include each venue's candles.
- Each candle has `openTimeIso`, `closeTimeIso` (the exclusive end of the interval), `open`, `high`, `low`, `close`, base-asset `volume`, and `closed`. The summary reports the opening, highest, lowest and closing prices, percentage change and range from the first opening price, and total base volume.
- `alignedComparison` compares the first and last timestamps present on every successful exchange. It includes each venue's price change and its closing price difference from the median in basis points. It is `null` with fewer than two successful exchanges or no shared timestamps.

All intervals start on UTC boundaries. Coinbase 4-hour candles are built from 2-hour candles, and HTX daily candles from 4-hour candles. By default, Hyperliquid returns perpetual markets; its HIP-3 markets, spot pairs and spot indexes can also be queried individually. The other nine exchanges return spot markets: USD on Coinbase and Kraken, and USDT on the rest. Each venue's `quote` field identifies its currency, and Hyperliquid spot, HIP-3 and outcome markets have `quote: null`.

See [`examples/cross-exchange-candles.ts`](./examples/cross-exchange-candles.ts) for a script that calls both tools.

### `getHyperliquidAccountSummary`

- **Input**: `address` (required, 42-character `0x` wallet address).
- **Output**: `exchange`, `address`, `accountValueUsd`, `totalNotionalPositionUsd`, `totalMarginUsedUsd`, `withdrawableUsd`, `openPositionsCount`, and `positions[]` (`coin`, `size`, `entryPrice`, `positionValueUsd`, `unrealizedPnlUsd`, `liquidationPrice`). This reads public on-chain account state for the address, so no key or signature is needed.

### Order book levels per exchange

The `depth` input is honoured where the exchange endpoint accepts a level count:

| Exchange | Levels loaded per side |
| --- | --- |
| Hyperliquid | 20 (fixed by the L2 book endpoint) |
| Binance | `depth`, up to 500 |
| Bybit | `depth`, up to 200 |
| OKX | `depth`, up to 400 |
| Bitget | `depth`, up to 150 |
| KuCoin | 100 (fixed Level 100 endpoint) |
| Gate.io | `depth`, up to 100 |
| Coinbase | `depth`, up to 200 |
| Kraken | `depth`, up to 500 |
| HTX | 20 (fixed request size) |

`levelsLoaded` in each depth summary reports how many levels were actually used.

## Hyperliquid symbols

Hyperliquid coin names are case-sensitive and cover more than the default perpetual DEX. The tools resolve every Hyperliquid `symbol` and `coin` with the SDK `resolveAsset()` helper before requesting data:

| Input | Resolved Hyperliquid market | Notes |
| --- | --- | --- |
| `BTC`, `btc`, `BTC-PERP`, `BTCUSDT` | `BTC` perpetual | Pair suffixes are removed only when the full name is not a Hyperliquid market |
| `kPEPE`, `KPEPE`, `kpepe` | `kPEPE` perpetual | Markets priced per 1,000 tokens keep the lower-case `k` prefix |
| `PURR/USDC` | `PURR/USDC` spot | Previously read the `PURR` perpetual book |
| `HYPE/USDC` | `@107` spot | Previously read the `HYPE` perpetual book |
| `@107` | `@107` spot | Spot book index |
| `xyz:TSLA`, `XYZ:TSLA` | `xyz:TSLA` HIP-3 perpetual | Builder-deployed DEX market |

- `market` in depth summaries and quotes shows the resolved market: `kPEPE-PERP`, `PURR/USDC`, `@107`, `xyz:TSLA-PERP`.
- `getHyperliquidCandles` returns the resolved coin, for example `@107` for `HYPE/USDC`.
- `getHyperliquidPerpSnapshot` and `getHyperliquidFundingRates` without a coin list cover the default perpetual DEX and every HIP-3 builder DEX (391 active markets on 27 December 2026, 214 of them HIP-3) and leave out delisted markets. A delisted market is still returned when asked for by name.
- `getHyperliquidPerpSnapshot` with only spot coins, such as `["HYPE/USDC"]`, reports that spot markets have no funding or open interest.
- HIP-3 coins and spot indexes exist only on Hyperliquid. On the other nine exchanges they fail with a message saying the market is Hyperliquid-only, which `getCrossExchangeQuotes` and `compareOrderBookDepth` list in `errors[]` while the Hyperliquid row is returned.
- Unknown Hyperliquid coins fail with `Unknown Hyperliquid coin "..."` and the accepted name forms, instead of the SDK library hint.

## Examples

`examples/hyperliquid-symbols.ts` resolves Hyperliquid symbols through the tools and prints the market each input maps to. Typecheck it with `npm run typecheck:examples` (`tsc --strict`) and run it with `npx tsx examples/hyperliquid-symbols.ts`.

Output captured from public mainnet endpoints on 27 December 2026 at about 23:46 UK time:

```text
Order book depth on Hyperliquid
  kPEPE      -> kPEPE-PERP     mid 0.003738 spread 2.68 bps
  KPEPE      -> kPEPE-PERP     mid 0.003738 spread 2.68 bps
  PURR/USDC  -> PURR/USDC      mid 0.075713 spread 13.6 bps
  HYPE/USDC  -> @107           mid 69.2055 spread 0.72 bps
  xyz:TSLA   -> xyz:TSLA-PERP  mid 392.385 spread 1.27 bps
  XYZ:TSLA   -> xyz:TSLA-PERP  mid 392.385 spread 1.27 bps
  BTC-PERP   -> BTC-PERP       mid 49111.5 spread 0.2 bps

Candles (1h, last 3)
  kpepe      -> kPEPE          3 bars, last close 0.003734
  HYPE/USDC  -> @107           3 bars, last close 69.204
  xyz:TSLA   -> xyz:TSLA       3 bars, last close 392.35

Perpetual snapshot for kPEPE, xyz:TSLA and BTC
  BTC        funding 8.19% annualised, 24h volume $2096574016
  kPEPE      funding -8.55% annualised, 24h volume $7423233
  xyz:TSLA   funding 1.01% annualised, 24h volume $2351008

Top 50 perpetuals by 24h volume include 29 HIP-3 markets.

Unknown symbol message: Unknown Hyperliquid coin "NOTACOIN". Use a perpetual ticker such as BTC or kPEPE, a spot pair such as PURR/USDC or HYPE/USDC, a spot index such as @107, or a HIP-3 coin such as xyz:TSLA.
```

## Example tool outputs

Captured on 27 December 2026 at about 10:23 UK time by calling the tools directly against public mainnet endpoints. Prices move constantly, so live results will differ.

`getCrossExchangeQuotes` with `{ "symbol": "BTC", "exchanges": ["hyperliquid", "binance", "okx", "coinbase", "kraken"] }`:

```json
{
  "symbol": "BTC",
  "queriedExchanges": 5,
  "succeededCount": 5,
  "crossVenueDispersionBps": 8.64,
  "quotes": [
    { "exchange": "binance", "market": "BTCUSDT", "bestBid": 49777.25, "bestAsk": 49777.26, "midPrice": 49777.255, "spreadBps": 0, "latencyMs": 398 },
    { "exchange": "coinbase", "market": "BTC-USD", "bestBid": 49745.77, "bestAsk": 49745.78, "midPrice": 49745.775, "spreadBps": 0, "latencyMs": 57 },
    { "exchange": "okx", "market": "BTC-USDT", "bestBid": 49782.9, "bestAsk": 49783, "midPrice": 49782.95, "spreadBps": 0.02, "latencyMs": 259 },
    { "exchange": "kraken", "market": "XXBTZUSD", "bestBid": 49739.9, "bestAsk": 49740, "midPrice": 49739.95, "spreadBps": 0.02, "latencyMs": 54 },
    { "exchange": "hyperliquid", "market": "BTC-PERP", "bestBid": 49757, "bestAsk": 49758, "midPrice": 49757.5, "spreadBps": 0.2, "latencyMs": 1515 }
  ],
  "errors": []
}
```

`getOrderBookDepth` with `{ "exchange": "hyperliquid", "symbol": "ETH", "bandBps": 10, "notionalUsd": 25000 }`:

```json
{
  "bandBps": 10,
  "notionalUsd": 25000,
  "summary": {
    "exchange": "hyperliquid",
    "market": "ETH-PERP",
    "bestBid": 1592.9,
    "bestAsk": 1593,
    "midPrice": 1592.95,
    "spreadBps": 0.63,
    "bidDepthWithinBpsUsd": 5402957,
    "askDepthWithinBpsUsd": 5422003,
    "buySlippageBps": 0.31,
    "sellSlippageBps": 0.31,
    "levelsLoaded": { "bids": 20, "asks": 20 },
    "latencyMs": 295
  }
}
```

`compareOrderBookDepth` with `{ "symbol": "ETH", "exchanges": ["hyperliquid", "binance", "coinbase"], "notionalUsd": 25000 }` (venue rows shortened to the ranking fields):

```json
{
  "symbol": "ETH",
  "bandBps": 10,
  "notionalUsd": 25000,
  "queriedExchanges": 3,
  "succeededCount": 3,
  "bestBuyVenue": "binance",
  "bestSellVenue": "binance",
  "deepestVenue": "hyperliquid",
  "venues": [
    { "exchange": "binance", "market": "ETHUSDT", "spreadBps": 0.06, "buySlippageBps": 0.03, "sellSlippageBps": 0.03 },
    { "exchange": "hyperliquid", "market": "ETH-PERP", "spreadBps": 0.63, "buySlippageBps": 0.31, "sellSlippageBps": 0.31 },
    { "exchange": "coinbase", "market": "ETH-USD", "spreadBps": 0.06, "buySlippageBps": 0.26, "sellSlippageBps": 1.84 }
  ],
  "errors": []
}
```

`getHyperliquidPerpSnapshot` with `{ "coins": ["HYPE"], "limit": 1 }`:

```json
{
  "exchange": "hyperliquid",
  "count": 1,
  "markets": [
    {
      "coin": "HYPE",
      "midPrice": 69.0955,
      "markPrice": 69.095,
      "oraclePrice": 69.0873,
      "fundingRate1h": 0.0000125,
      "fundingRateAnnualisedPct": 10.95,
      "openInterest": 19010976.62,
      "dayNotionalVolumeUsd": 81461210
    }
  ]
}
```

`getHyperliquidFundingRates` with `{ "limit": 2, "minDayVolumeUsd": 10000000 }` (rows shortened to coin and funding fields):

```json
{
  "exchange": "hyperliquid",
  "totalEligibleMarkets": 9,
  "minDayVolumeUsd": 10000000,
  "highestPositive": [
    { "coin": "BTC", "fundingRate1h": 0.0000125, "fundingRateAnnualisedPct": 10.95 },
    { "coin": "ZEC", "fundingRate1h": 0.0000125, "fundingRateAnnualisedPct": 10.95 }
  ],
  "mostNegative": [
    { "coin": "XMR", "fundingRate1h": -0.0000318218, "fundingRateAnnualisedPct": -27.88 },
    { "coin": "XRP", "fundingRate1h": -0.0000042982, "fundingRateAnnualisedPct": -3.77 }
  ]
}
```

`getHyperliquidCandles` with `{ "coin": "SOL", "interval": "4h", "limit": 2 }`:

```json
{
  "exchange": "hyperliquid",
  "coin": "SOL",
  "interval": "4h",
  "count": 2,
  "candles": [
    { "openTimeIso": "2026-12-27T04:00:00.000Z", "closeTimeIso": "2026-12-27T07:59:59.999Z", "open": 59.791, "high": 60.391, "low": 59.776, "close": 60.244, "volume": 180507.2, "trades": 5858 },
    { "openTimeIso": "2026-12-27T08:00:00.000Z", "closeTimeIso": "2026-12-27T11:59:59.999Z", "open": 60.25, "high": 60.598, "low": 60.158, "close": 60.323, "volume": 94604.88, "trades": 4033 }
  ]
}
```

`getHyperliquidAccountSummary` with `{ "address": "0x0000000000000000000000000000000000000000" }`:

```json
{
  "exchange": "hyperliquid",
  "address": "0x0000000000000000000000000000000000000000",
  "accountValueUsd": 586.345049,
  "totalNotionalPositionUsd": 0,
  "totalMarginUsedUsd": 0,
  "withdrawableUsd": 586.345049,
  "openPositionsCount": 0,
  "positions": []
}
```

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
| Kraken | `XBTUSD` (response key `XXBTZUSD`) | [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) | [docs.siebly.com/kraken/](https://docs.siebly.com/kraken/) |
| HTX | `btcusdt` (returned upper-cased as `BTCUSDT`) | [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx/](https://docs.siebly.com/htx/) |

## Security guidance

This package is read-only and uses public market data endpoints only. It never signs requests, never reads API keys from the environment, and cannot place, amend, or cancel orders. `getHyperliquidAccountSummary` reads public account state for an address you pass in.

If you extend this toolset with authenticated account or order-placement tools:
- Enforce strict IP whitelists on every exchange API key, limited to the servers that run your agent.
- Grant only the minimum permissions needed for the exact endpoints your agent calls. Never enable withdrawal permissions on an agent key.
- On Hyperliquid, use a dedicated API wallet rather than your main signing key, and keep keys in server-side environment variables only.
- Test new signed tools on testnet first (the Hyperliquid SDK supports `testnet: true`) before pointing them at mainnet.
- Keep order placement behind an approval step, and cap order size in your own code before any request is signed.

See [`SECURITY.md`](./SECURITY.md) for reporting details.

## Troubleshooting

- **One exchange fails in `getCrossExchangeQuotes` or `compareOrderBookDepth`**: Some exchanges apply regional IP restrictions on public endpoints (for example, Binance or Bybit from certain cloud regions). Both tools use `Promise.allSettled` so unaffected exchanges still return live data, and failed venues are reported in `errors[]`. Pass `createCryptoMarketTools({ exchanges: [...] })` to limit queries to venues reachable from your host.
- **Timeouts on slow hosts**: Increase or decrease `timeoutMs` in `createCryptoMarketTools({ timeoutMs: 15_000 })`. Default is `10_000` ms per exchange call.
- **Null slippage in `getOrderBookDepth` or `compareOrderBookDepth`**: `buySlippageBps` or `sellSlippageBps` returns `null` when the requested `notionalUsd` exceeds the total USD liquidity available in the loaded order book levels. Increase `depth` (up to `200`) or lower `notionalUsd`. On Hyperliquid, KuCoin, and HTX the level count is fixed, so lowering `notionalUsd` is the only option there.
- **Unknown symbol**: a single-venue `getOrderBookDepth` call throws, for example `Invalid symbol.` on Binance. `getCrossExchangeQuotes` and `compareOrderBookDepth` keep going and list each failed venue in `errors[]` with the exchange message and code, such as `Instrument ID does not exist. (code 51001)` on OKX.
- **Hyperliquid coin names**: letter case is folded, so `KPEPE` and `kpepe` both resolve to `kPEPE`. `PEPE` is not a Hyperliquid market and fails with `Unknown Hyperliquid coin "PEPE"` plus the accepted name forms. See [Hyperliquid symbols](#hyperliquid-symbols) for spot pairs and HIP-3 markets.
- **HIP-3 funding extremes**: HIP-3 builder markets are included in `getHyperliquidFundingRates`. Thin HIP-3 markets can show very large annualised funding, so raise `minDayVolumeUsd` if you only want liquid markets.
- **USD and USDT quotes mixed**: Coinbase and Kraken books are quoted in USD, the other spot venues in USDT, and Hyperliquid books are perpetual markets. Small `crossVenueDispersionBps` values can reflect the USD/USDT difference as well as venue pricing.
- **Kraken market names**: Kraken responses use internal pair keys such as `XXBTZUSD`, which is what `market` shows for Kraken rows.
- **AI SDK versions**: the examples use AI SDK 7 (`tool()` with `inputSchema`, `stopWhen: isStepCount(n)`). AI SDK 7 renamed `stepCountIs` to `isStepCount` and keeps `stepCountIs` as an alias, so older snippets that import `stepCountIs` still compile on version 7.
- **Calling `execute` directly**: the AI SDK types `execute` as optional, hence the `!` in the manual call above. Every tool in this package defines `execute`.

## Related tools

- [`hyperliquid-api-mcp`](https://github.com/harbourlark/hyperliquid-api-mcp): Model Context Protocol server for Hyperliquid perpetuals
- [`crypto-exchange-mcp-server`](https://github.com/harbourlark/crypto-exchange-mcp-server): Unified MCP server across all 10 active Siebly SDKs
- [`perp-funding-radar`](https://github.com/harbourlark/perp-funding-radar): Cross-exchange perpetual funding rate CLI and library
- [`hyperliquid-ws-stream`](https://github.com/harbourlark/hyperliquid-ws-stream): Real-time Hyperliquid WebSocket CLI and AsyncGenerator stream
- [`tradingview-crypto-webhook`](https://github.com/harbourlark/tradingview-crypto-webhook): 10-exchange TradingView webhook server built on Siebly SDKs
