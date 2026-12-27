import type { ResolvedAsset } from "@siebly/hyperliquid-api";
import { RestClient as HyperliquidClient } from "@siebly/hyperliquid-api";

let resolverClient: HyperliquidClient | undefined;
function getResolverClient(): HyperliquidClient {
  resolverClient ??= new HyperliquidClient();
  return resolverClient;
}

const MARKET_SYMBOL_RE = /^[A-Za-z0-9@#:/._-]{1,32}$/;

export const HYPERLIQUID_COIN_HINT =
  'Use a perpetual ticker such as BTC or kPEPE, a spot pair such as PURR/USDC or HYPE/USDC, a spot index such as @107, or a HIP-3 coin such as xyz:TSLA.';

/** Validate a market symbol while keeping the characters Hyperliquid coin names use (/, @, : and #). */
export function cleanMarketSymbol(rawSymbol: string): string {
  const cleaned = typeof rawSymbol === "string" ? rawSymbol.trim() : "";
  if (!MARKET_SYMBOL_RE.test(cleaned) || !/[A-Za-z0-9]/.test(cleaned)) {
    throw new Error(`Invalid asset symbol "${String(rawSymbol)}". ${HYPERLIQUID_COIN_HINT}`);
  }
  return cleaned;
}

async function tryResolve(name: string): Promise<ResolvedAsset | null> {
  try {
    return await getResolverClient().resolveAsset(name);
  } catch (err) {
    if (err instanceof Error && /Unknown Hyperliquid asset/.test(err.message)) return null;
    throw err;
  }
}

/**
 * Resolve a Hyperliquid coin through the SDK resolveAsset(), so KPEPE and kpepe -> kPEPE,
 * HYPE/USDC -> @107 and XYZ:TSLA -> xyz:TSLA. Pair forms accepted on the other exchanges
 * (BTC-PERP, BTCUSDT, BTC-USDT, ETH/USDC) are reduced to the base perpetual only when the
 * full name is not itself a Hyperliquid market, so spot pairs such as PURR/USDC stay spot.
 */
export async function resolveHyperliquidAsset(rawSymbol: string): Promise<ResolvedAsset> {
  const cleaned = cleanMarketSymbol(rawSymbol);
  const direct = await tryResolve(cleaned);
  if (direct) return direct;

  const candidates: string[] = [];
  const withoutPerp = cleaned.replace(/[-_/]?PERP$/i, "");
  if (withoutPerp && withoutPerp !== cleaned) candidates.push(withoutPerp);
  if (!cleaned.includes("/")) {
    const withoutQuote = withoutPerp.replace(/[-_]?(USDT|USDC|USD)$/i, "");
    if (withoutQuote && withoutQuote !== withoutPerp) candidates.push(withoutQuote);
  } else {
    const base = cleaned.split("/")[0] ?? "";
    if (base) candidates.push(base);
  }
  for (const candidate of candidates) {
    const resolved = await tryResolve(candidate);
    if (resolved) return resolved;
  }
  throw new Error(`Unknown Hyperliquid coin "${cleaned}". ${HYPERLIQUID_COIN_HINT}`);
}

/** Human label for a resolved Hyperliquid coin: spot markets and outcomes keep their name, perps get -PERP. */
export function hyperliquidMarketLabel(asset: Pick<ResolvedAsset, "canonicalName" | "kind">): string {
  return asset.kind === "spot" || asset.kind === "outcome"
    ? asset.canonicalName
    : `${asset.canonicalName}-PERP`;
}

/** HIP-3 builder DEX prefix of a coin such as xyz:TSLA, or null for default DEX and spot coins. */
export function hyperliquidDexOf(coin: string): string | null {
  const colon = coin.indexOf(":");
  return colon > 0 ? coin.slice(0, colon) : null;
}

/**
 * Base asset used for the other nine exchanges. Spot pairs use their base token
 * (PURR/USDC -> PURR), quote and PERP suffixes are stripped, and the result is upper-cased.
 * Returns null when the symbol has no plain base asset, for example HIP-3 coins (xyz:TSLA)
 * or spot indexes (@107).
 */
export function cexBaseFromSymbol(rawSymbol: string): string | null {
  const cleaned = cleanMarketSymbol(rawSymbol);
  if (cleaned.includes(":") || cleaned.startsWith("@") || cleaned.startsWith("#")) return null;
  let base = cleaned;
  if (base.includes("/")) base = base.split("/")[0] ?? "";
  base = base
    .toUpperCase()
    .replace(/[-_]?PERP$/, "")
    .replace(/[-_]?(USDT|USDC|USD)$/, "");
  return /^[A-Z0-9]{1,20}$/.test(base) ? base : null;
}
