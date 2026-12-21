import type {
  BookLevel,
  DepthComparisonResult,
  DepthSummary,
  ExchangeQuote,
  HyperliquidFundingRanking,
  HyperliquidPerpSnapshot,
  NormalizedOrderBook,
} from "./types.js";

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function estimateSlippageBps(
  levels: readonly BookLevel[],
  midPrice: number,
  notionalUsd: number,
  side: "buy" | "sell",
): number | null {
  let remainingUsd = notionalUsd;
  let totalBase = 0;
  let spentUsd = 0;

  for (const level of levels) {
    const levelUsd = level.price * level.size;
    if (levelUsd >= remainingUsd) {
      totalBase += remainingUsd / level.price;
      spentUsd += remainingUsd;
      remainingUsd = 0;
      break;
    }
    totalBase += level.size;
    spentUsd += levelUsd;
    remainingUsd -= levelUsd;
  }

  if (remainingUsd > 0 || totalBase === 0 || midPrice <= 0) {
    return null;
  }

  const avgPrice = spentUsd / totalBase;
  const diff = side === "buy" ? avgPrice - midPrice : midPrice - avgPrice;
  return round((diff / midPrice) * 10_000, 2);
}

export function bookToQuote(book: NormalizedOrderBook): ExchangeQuote {
  const bestBid = book.bids[0]?.price ?? 0;
  const bestAsk = book.asks[0]?.price ?? 0;
  const midPrice = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : 0;
  const spreadBps =
    midPrice > 0 ? round(((bestAsk - bestBid) / midPrice) * 10_000, 2) : 0;

  return {
    exchange: book.exchange,
    market: book.market,
    bestBid,
    bestAsk,
    midPrice: round(midPrice, 6),
    spreadBps,
    latencyMs: book.latencyMs,
  };
}

export function summarizeDepth(
  book: NormalizedOrderBook,
  bandBps = 10,
  notionalUsd = 25_000,
): DepthSummary {
  const quote = bookToQuote(book);
  const bandRatio = bandBps / 10_000;
  const minBid = quote.midPrice * (1 - bandRatio);
  const maxAsk = quote.midPrice * (1 + bandRatio);

  let bidDepthUsd = 0;
  for (const l of book.bids) {
    if (l.price >= minBid) bidDepthUsd += l.price * l.size;
  }

  let askDepthUsd = 0;
  for (const l of book.asks) {
    if (l.price <= maxAsk) askDepthUsd += l.price * l.size;
  }

  return {
    exchange: book.exchange,
    market: book.market,
    bestBid: quote.bestBid,
    bestAsk: quote.bestAsk,
    midPrice: quote.midPrice,
    spreadBps: quote.spreadBps,
    bidDepthWithinBpsUsd: Math.round(bidDepthUsd),
    askDepthWithinBpsUsd: Math.round(askDepthUsd),
    buySlippageBps: estimateSlippageBps(book.asks, quote.midPrice, notionalUsd, "buy"),
    sellSlippageBps: estimateSlippageBps(book.bids, quote.midPrice, notionalUsd, "sell"),
    levelsLoaded: { bids: book.bids.length, asks: book.asks.length },
    latencyMs: book.latencyMs,
  };
}

function combinedSlippageScore(summary: DepthSummary): number {
  if (summary.buySlippageBps !== null && summary.sellSlippageBps !== null) {
    return (summary.buySlippageBps + summary.sellSlippageBps) / 2;
  }
  if (summary.buySlippageBps !== null) return summary.buySlippageBps + 1_000;
  if (summary.sellSlippageBps !== null) return summary.sellSlippageBps + 1_000;
  return Number.POSITIVE_INFINITY;
}

export function rankDepthComparison(
  summaries: readonly DepthSummary[],
): DepthComparisonResult {
  const venues = [...summaries].sort((a, b) => {
    const scoreDiff = combinedSlippageScore(a) - combinedSlippageScore(b);
    if (scoreDiff !== 0 && Number.isFinite(scoreDiff)) return scoreDiff;
    if (scoreDiff !== 0) return Number.isFinite(combinedSlippageScore(a)) ? -1 : 1;
    const depthA = a.bidDepthWithinBpsUsd + a.askDepthWithinBpsUsd;
    const depthB = b.bidDepthWithinBpsUsd + b.askDepthWithinBpsUsd;
    return depthB - depthA;
  });

  let bestBuy: DepthSummary | null = null;
  let bestSell: DepthSummary | null = null;
  let deepest: DepthSummary | null = null;

  for (const v of venues) {
    if (
      v.buySlippageBps !== null &&
      (bestBuy === null || v.buySlippageBps < (bestBuy.buySlippageBps ?? Number.POSITIVE_INFINITY))
    ) {
      bestBuy = v;
    }
    if (
      v.sellSlippageBps !== null &&
      (bestSell === null || v.sellSlippageBps < (bestSell.sellSlippageBps ?? Number.POSITIVE_INFINITY))
    ) {
      bestSell = v;
    }
    const totalDepth = v.bidDepthWithinBpsUsd + v.askDepthWithinBpsUsd;
    const bestDepth = deepest
      ? deepest.bidDepthWithinBpsUsd + deepest.askDepthWithinBpsUsd
      : -1;
    if (totalDepth > bestDepth) {
      deepest = v;
    }
  }

  return {
    bestBuyVenue: bestBuy?.exchange ?? null,
    bestSellVenue: bestSell?.exchange ?? null,
    deepestVenue: deepest?.exchange ?? null,
    venues,
  };
}

export function rankHyperliquidFunding(
  markets: readonly HyperliquidPerpSnapshot[],
  options: { limit?: number; minDayVolumeUsd?: number } = {},
): HyperliquidFundingRanking {
  const limit = Math.max(1, options.limit ?? 5);
  const minDayVolumeUsd = Math.max(0, options.minDayVolumeUsd ?? 1_000_000);

  const eligible = markets.filter(
    (m) => Number.isFinite(m.fundingRate1h) && m.dayNotionalVolumeUsd >= minDayVolumeUsd,
  );

  const highestPositive = [...eligible]
    .filter((m) => m.fundingRate1h > 0)
    .sort((a, b) => b.fundingRate1h - a.fundingRate1h)
    .slice(0, limit);

  const mostNegative = [...eligible]
    .filter((m) => m.fundingRate1h < 0)
    .sort((a, b) => a.fundingRate1h - b.fundingRate1h)
    .slice(0, limit);

  return {
    totalEligibleMarkets: eligible.length,
    minDayVolumeUsd,
    highestPositive,
    mostNegative,
  };
}
