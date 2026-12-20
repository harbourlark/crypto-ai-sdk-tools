# Changelog

## 0.1.1 (2026-12-20)

- Added `CryptoMarketToolsOptions` (`exchanges` and `timeoutMs`) to `createCryptoMarketTools()` so agents can scope default venues and bound per-exchange request latency.
- Added lazy per-exchange SDK client reuse to avoid reinstantiating REST clients on every tool invocation.
- Deduplicated `exchanges` arrays in `getCrossExchangeQuotes` and `createCryptoMarketTools`.
- Sorted normalised order book bids descending and asks ascending, and rejected empty order books or blank symbols with clear errors.
- Added live 8-check mainnet smoke suite (`examples/smoke-tools.mjs`, `npm run smoke`) and Next.js App Router streaming example (`examples/nextjs-route.ts`).
- Expanded documentation with architecture diagram, full 6-tool reference, 10-exchange Siebly SDK matrix, security guidance, troubleshooting, `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`.

## 0.1.0 (2026-12-20)

- Initial release with 6 read-only Vercel AI SDK tools across Hyperliquid and 9 other major crypto exchanges via Siebly SDKs.
