# Security Policy

## Scope

`crypto-ai-sdk-tools` is a read-only market data toolset that calls public exchange endpoints through the typed [Siebly](https://siebly.io/) SDKs. It does not require API keys, private keys, or wallet secrets.

## Guidance for authenticated extensions

If you fork or extend this repository to add authenticated trading or account tools:

1. Always configure strict IP whitelists on exchange API keys.
2. Grant only the minimum permissions required for the exact operations your agent performs. Never enable withdrawals on agent keys.
3. For Hyperliquid, use a scoped API wallet with limited permissions rather than your primary wallet key.
4. Never commit `.env` files, keys, or signed payloads to source control.

## Reporting a vulnerability

Please open a GitHub Security Advisory on this repository or report non-sensitive issues via [GitHub Issues](https://github.com/harbourlark/crypto-ai-sdk-tools/issues).
