# Changelog

## Unreleased

- Added `getExchangeCandles` and `compareCrossExchangeCandles` for UTC-aligned OHLCV candles across all 10 active Siebly SDKs, with closed-candle filtering, gap counts and summaries.

- Hyperliquid `symbol` and `coin` inputs are resolved through the SDK `resolveAsset()` helper, so `KPEPE` and `kpepe` map to `kPEPE`, `PURR/USDC` and `HYPE/USDC` read the spot books (previously the `PURR` and `HYPE` perpetuals), and `XYZ:TSLA` maps to `xyz:TSLA`. Depth summaries and quotes label the resolved market.
- `getHyperliquidPerpSnapshot` and `getHyperliquidFundingRates` without a coin list now include active HIP-3 builder DEX perpetuals and exclude delisted markets. Named coins are resolved, so `xyz:TSLA` is found on its builder DEX.
- HIP-3 coins and spot indexes on the other nine exchanges fail with a Hyperliquid-only message. Unknown Hyperliquid coins fail with the accepted name forms instead of the SDK metadata hint. Single-venue tools report SDK failures as readable messages.
- Added `examples/hyperliquid-symbols.ts`, `tsconfig.examples.json` and `npm run typecheck:examples`, plus offline tests for the symbol helpers.

- Expanded the README with a per-tool input and output reference, order book level counts per exchange, example outputs captured from public mainnet endpoints, direct `execute` usage, AI SDK 7 `isStepCount` examples, and extended security and troubleshooting notes.
- Fixed `errors[]` entries in `getCrossExchangeQuotes` and `compareOrderBookDepth` showing `"[object Object]"` when a Siebly SDK rejected with a plain response object (Binance, OKX, Bitget, Gate.io, Coinbase, Kraken, HTX). Entries now carry the exchange message and code.
- Unknown symbols on Bybit and KuCoin now fail with a clear "No order book returned" message instead of a `TypeError`.

## 0.2.0 (2026-12-21)

- Added `compareOrderBookDepth` (and `compareOrderBookDepthTool`) to compare live L2 order book depth and buy/sell execution slippage across up to 10 crypto exchanges in parallel, returning `bestBuyVenue`, `bestSellVenue`, `deepestVenue`, and ranked venue summaries.
- Added `getHyperliquidFundingRates` (and `getHyperliquidFundingRatesTool`) to rank live Hyperliquid perpetual markets with the highest positive and most negative 1h/annualised funding rates above a configurable 24-hour volume threshold.
- Exported pure ranking helpers `rankDepthComparison` and `rankHyperliquidFunding` plus `DepthComparisonResult` and `HyperliquidFundingRanking` types.
- Added a `node:test` unit test suite (`test/tools.test.mjs`, `npm test`) wired into `prepublishOnly` and GitHub Actions CI, and expanded live mainnet smoke checks to 10 checks.

## 0.1.1 (2026-12-20)

- Added `CryptoMarketToolsOptions` (`exchanges` and `timeoutMs`) to `createCryptoMarketTools()` so agents can scope default venues and bound per-exchange request latency.
- Added lazy per-exchange SDK client reuse to avoid reinstantiating REST clients on every tool invocation.
- Deduplicated `exchanges` arrays in `getCrossExchangeQuotes` and `createCryptoMarketTools`.
- Sorted normalised order book bids descending and asks ascending, and rejected empty order books or blank symbols with clear errors.
- Added live 8-check mainnet smoke suite (`examples/smoke-tools.mjs`, `npm run smoke`) and Next.js App Router streaming example (`examples/nextjs-route.ts`).
- Expanded documentation with architecture diagram, full 6-tool reference, 10-exchange Siebly SDK matrix, security guidance, troubleshooting, `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`.

## 0.1.0 (2026-12-20)

- Initial release with 6 read-only Vercel AI SDK tools across Hyperliquid and 9 other major crypto exchanges via Siebly SDKs.
