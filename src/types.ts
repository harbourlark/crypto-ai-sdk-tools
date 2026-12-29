export const ALL_EXCHANGES = [
  "hyperliquid",
  "binance",
  "bybit",
  "okx",
  "bitget",
  "kucoin",
  "gate",
  "coinbase",
  "kraken",
  "htx",
] as const;

export type ExchangeId = (typeof ALL_EXCHANGES)[number];

export interface CryptoMarketToolsOptions {
  /**
   * Default subset of exchanges queried by getCrossExchangeQuotes,
   * compareOrderBookDepth and compareCrossExchangeCandles when the caller does
   * not specify an exchanges array.
   * Defaults to all 10 exchanges.
   */
  exchanges?: readonly ExchangeId[];
  /**
   * Per-exchange request timeout in milliseconds. Defaults to 10000 ms.
   */
  timeoutMs?: number;
}

export interface ExchangeDescriptor {
  id: ExchangeId;
  name: string;
  marketFormat: string;
  sdk: string;
  capabilities: readonly string[];
}

export interface BookLevel {
  price: number;
  size: number;
}

export interface NormalizedOrderBook {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  bids: BookLevel[];
  asks: BookLevel[];
  latencyMs: number;
  timestampMs: number;
}

export interface ExchangeQuote {
  exchange: ExchangeId;
  market: string;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadBps: number;
  latencyMs: number;
}

export interface DepthSummary {
  exchange: ExchangeId;
  market: string;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadBps: number;
  bidDepthWithinBpsUsd: number;
  askDepthWithinBpsUsd: number;
  buySlippageBps: number | null;
  sellSlippageBps: number | null;
  levelsLoaded: { bids: number; asks: number };
  latencyMs: number;
}

export interface DepthComparisonResult {
  bestBuyVenue: ExchangeId | null;
  bestSellVenue: ExchangeId | null;
  deepestVenue: ExchangeId | null;
  venues: DepthSummary[];
}

export interface HyperliquidPerpSnapshot {
  coin: string;
  midPrice: number | null;
  markPrice: number;
  oraclePrice: number;
  fundingRate1h: number;
  fundingRateAnnualisedPct: number;
  openInterest: number;
  dayNotionalVolumeUsd: number;
}

export interface HyperliquidFundingRanking {
  totalEligibleMarkets: number;
  minDayVolumeUsd: number;
  highestPositive: HyperliquidPerpSnapshot[];
  mostNegative: HyperliquidPerpSnapshot[];
}

export interface NormalizedCandle {
  openTimeIso: string;
  closeTimeIso: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  trades: number;
}
