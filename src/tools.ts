import { tool } from "ai";
import { z } from "zod";
import {
  DEFAULT_TIMEOUT_MS,
  EXCHANGE_DESCRIPTORS,
  fetchExchangeOrderBook,
  fetchHyperliquidAccountSummary,
  fetchHyperliquidCandles,
  fetchHyperliquidPerps,
  formatExchangeError,
} from "./exchanges.js";
import {
  bookToQuote,
  rankDepthComparison,
  rankHyperliquidFunding,
  summarizeDepth,
} from "./metrics.js";
import {
  ALL_EXCHANGES,
  type CryptoMarketToolsOptions,
  type DepthSummary,
  type ExchangeId,
} from "./types.js";
import { resolveHyperliquidAsset } from "./hyperliquid-coins.js";
import {
  MARKET_CANDLE_INTERVALS,
  compareCrossExchangeCandles,
  fetchExchangeCandles,
} from "./candles.js";

const exchangeEnum = z.enum(ALL_EXCHANGES);

const candleIntervalEnum = z.enum([
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "2h",
  "4h",
  "8h",
  "12h",
  "1d",
  "3d",
  "1w",
  "1M",
]);

async function readable<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw new Error(formatExchangeError(err));
  }
}

function dedupeExchanges(exchanges: readonly ExchangeId[]): ExchangeId[] {
  return Array.from(new Set(exchanges));
}

export function createCryptoMarketTools(options: CryptoMarketToolsOptions = {}) {
  const defaultExchanges: readonly ExchangeId[] =
    options.exchanges && options.exchanges.length > 0
      ? dedupeExchanges(options.exchanges)
      : ALL_EXCHANGES;
  const timeoutMs =
    options.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;

  const listSupportedExchanges = tool({
    description:
      "List all 10 supported crypto exchanges, their symbol formats, SDK packages, and read-only market data capabilities.",
    inputSchema: z.object({}),
    execute: async () => ({
      count: EXCHANGE_DESCRIPTORS.length,
      defaultExchanges,
      exchanges: EXCHANGE_DESCRIPTORS,
    }),
  });

  const getCrossExchangeQuotes = tool({
    description:
      "Fetch and compare live top-of-book bid, ask, mid-price, and spread in basis points across up to 10 crypto exchanges (Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, and HTX).",
    inputSchema: z.object({
      symbol: z
        .string()
        .default("BTC")
        .describe("Base asset symbol such as BTC, ETH, or SOL."),
      exchanges: z
        .array(exchangeEnum)
        .optional()
        .describe("Optional subset of exchanges to query. Defaults to all configured exchanges."),
    }),
    execute: async ({ symbol, exchanges }) => {
      const base = symbol.trim();
      if (!base) {
        throw new Error("Invalid empty symbol.");
      }
      const targets: readonly ExchangeId[] =
        exchanges && exchanges.length > 0
          ? dedupeExchanges(exchanges)
          : defaultExchanges;

      const settled = await Promise.allSettled(
        targets.map((ex) => fetchExchangeOrderBook(ex, base, 20, timeoutMs)),
      );

      const quotes = [];
      const errors: Array<{ exchange: ExchangeId; error: string }> = [];

      for (let i = 0; i < settled.length; i++) {
        const outcome = settled[i];
        const ex = targets[i];
        if (!outcome || !ex) continue;
        if (outcome.status === "fulfilled") {
          quotes.push(bookToQuote(outcome.value));
        } else {
          errors.push({
            exchange: ex,
            error:
              formatExchangeError(outcome.reason),
          });
        }
      }

      quotes.sort((a, b) => a.spreadBps - b.spreadBps);

      const mids = quotes.map((q) => q.midPrice).filter((p) => p > 0);
      const minMid = mids.length > 0 ? Math.min(...mids) : null;
      const maxMid = mids.length > 0 ? Math.max(...mids) : null;
      const crossVenueDispersionBps =
        minMid && maxMid && minMid > 0
          ? Math.round(((maxMid - minMid) / minMid) * 10_000 * 100) / 100
          : null;

      return {
        symbol: base,
        queriedExchanges: targets.length,
        succeededCount: quotes.length,
        crossVenueDispersionBps,
        quotes,
        errors,
      };
    },
  });

  const getOrderBookDepth = tool({
    description:
      "Measure live L2 order book depth within a basis-point band and estimate buy/sell execution slippage in basis points for a given USD notional order size on one of the 10 supported exchanges.",
    inputSchema: z.object({
      exchange: exchangeEnum.default("hyperliquid"),
      symbol: z
        .string()
        .default("BTC")
        .describe("Base asset symbol such as BTC, ETH, or SOL."),
      bandBps: z
        .number()
        .positive()
        .max(500)
        .default(10)
        .describe("Basis-point distance from mid-price used to sum bid/ask depth."),
      notionalUsd: z
        .number()
        .positive()
        .default(25_000)
        .describe("USD notional order size for buy/sell slippage estimates."),
      depth: z
        .number()
        .int()
        .min(10)
        .max(200)
        .default(50)
        .describe("Number of order book levels to request where supported."),
    }),
    execute: async ({ exchange, symbol, bandBps, notionalUsd, depth }) => {
      const book = await readable(() =>
        fetchExchangeOrderBook(exchange, symbol, depth, timeoutMs),
      );
      return {
        bandBps,
        notionalUsd,
        summary: summarizeDepth(book, bandBps, notionalUsd),
      };
    },
  });

  const compareOrderBookDepth = tool({
    description:
      "Compare live L2 order book depth within a basis-point band and buy/sell slippage for a target USD order size across multiple crypto exchanges in parallel, ranking venues by tightest slippage and deepest liquidity.",
    inputSchema: z.object({
      symbol: z
        .string()
        .default("BTC")
        .describe("Base asset symbol such as BTC, ETH, or SOL."),
      exchanges: z
        .array(exchangeEnum)
        .optional()
        .describe("Optional subset of exchanges to compare. Defaults to all configured exchanges."),
      bandBps: z
        .number()
        .positive()
        .max(500)
        .default(10)
        .describe("Basis-point distance from mid-price used to sum bid/ask depth."),
      notionalUsd: z
        .number()
        .positive()
        .default(25_000)
        .describe("USD notional order size for buy/sell slippage estimates."),
      depth: z
        .number()
        .int()
        .min(10)
        .max(200)
        .default(50)
        .describe("Number of order book levels to request where supported."),
    }),
    execute: async ({ symbol, exchanges, bandBps, notionalUsd, depth }) => {
      const base = symbol.trim();
      if (!base) {
        throw new Error("Invalid empty symbol.");
      }
      const targets: readonly ExchangeId[] =
        exchanges && exchanges.length > 0
          ? dedupeExchanges(exchanges)
          : defaultExchanges;

      const settled = await Promise.allSettled(
        targets.map((ex) => fetchExchangeOrderBook(ex, base, depth, timeoutMs)),
      );

      const summaries: DepthSummary[] = [];
      const errors: Array<{ exchange: ExchangeId; error: string }> = [];

      for (let i = 0; i < settled.length; i++) {
        const outcome = settled[i];
        const ex = targets[i];
        if (!outcome || !ex) continue;
        if (outcome.status === "fulfilled") {
          summaries.push(summarizeDepth(outcome.value, bandBps, notionalUsd));
        } else {
          errors.push({
            exchange: ex,
            error:
              formatExchangeError(outcome.reason),
          });
        }
      }

      const ranked = rankDepthComparison(summaries);

      return {
        symbol: base,
        bandBps,
        notionalUsd,
        queriedExchanges: targets.length,
        succeededCount: ranked.venues.length,
        ...ranked,
        errors,
      };
    },
  });

  const getHyperliquidPerpSnapshot = tool({
    description:
      "Fetch live Hyperliquid perpetual futures mark/oracle/mid prices, 1-hour and annualised funding rates, open interest, and 24-hour notional volume.",
    inputSchema: z.object({
      coins: z
        .array(z.string())
        .optional()
        .describe("Optional list of coin tickers such as ['BTC', 'ETH', 'SOL']."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(10)
        .describe("Maximum number of markets sorted by 24h notional volume."),
    }),
    execute: async ({ coins, limit }) => {
      const markets = await readable(() => fetchHyperliquidPerps(coins, limit, timeoutMs));
      return {
        exchange: "hyperliquid" as const,
        count: markets.length,
        markets,
      };
    },
  });

  const getHyperliquidFundingRates = tool({
    description:
      "Rank live Hyperliquid perpetual futures markets with the highest positive and most negative 1-hour and annualised funding rates above a minimum 24-hour volume threshold.",
    inputSchema: z.object({
      limit: z
        .number()
        .int()
        .min(1)
        .max(25)
        .default(5)
        .describe("Number of top positive and top negative funding markets to return."),
      minDayVolumeUsd: z
        .number()
        .min(0)
        .default(1_000_000)
        .describe("Minimum 24-hour notional USD volume to filter out illiquid markets."),
    }),
    execute: async ({ limit, minDayVolumeUsd }) => {
      const allMarkets = await readable(() =>
        fetchHyperliquidPerps(undefined, 1000, timeoutMs),
      );
      return {
        exchange: "hyperliquid" as const,
        ...rankHyperliquidFunding(allMarkets, { limit, minDayVolumeUsd }),
      };
    },
  });

  const getHyperliquidCandles = tool({
    description:
      "Fetch historical OHLCV candlestick bars for a Hyperliquid perpetual market.",
    inputSchema: z.object({
      coin: z.string().default("BTC").describe("Coin ticker such as BTC, ETH, or SOL."),
      interval: candleIntervalEnum.default("1h"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .default(24)
        .describe("Number of most recent candles to return."),
    }),
    execute: async ({ coin, interval, limit }) => {
      const candles = await readable(() =>
        fetchHyperliquidCandles(coin, interval, limit, timeoutMs),
      );
      const base = (await resolveHyperliquidAsset(coin)).canonicalName;
      return {
        exchange: "hyperliquid" as const,
        coin: base,
        interval,
        count: candles.length,
        candles,
      };
    },
  });

  const getHyperliquidAccountSummary = tool({
    description:
      "Inspect read-only Hyperliquid perpetual account value, margin summary, withdrawable balance, and open positions for a public 0x wallet address.",
    inputSchema: z.object({
      address: z
        .string()
        .regex(/^0x[a-fA-F0-9]{40}$/, "Expected a 42-character 0x wallet address."),
    }),
    execute: async ({ address }) => {
      const summary = await readable(() =>
        fetchHyperliquidAccountSummary(address, timeoutMs),
      );
      return {
        exchange: "hyperliquid" as const,
        address,
        accountValueUsd: Number(summary.marginSummary.accountValue),
        totalNotionalPositionUsd: Number(summary.marginSummary.totalNtlPos),
        totalMarginUsedUsd: Number(summary.marginSummary.totalMarginUsed),
        withdrawableUsd: Number(summary.withdrawable),
        openPositionsCount: summary.assetPositions.length,
        positions: summary.assetPositions.map((p) => ({
          coin: p.position.coin,
          size: Number(p.position.szi),
          entryPrice: p.position.entryPx ? Number(p.position.entryPx) : null,
          positionValueUsd: Number(p.position.positionValue),
          unrealizedPnlUsd: Number(p.position.unrealizedPnl),
          liquidationPrice: p.position.liquidationPx
            ? Number(p.position.liquidationPx)
            : null,
        })),
      };
    },
  });

  const candleSymbol = z
    .string()
    .default("BTC")
    .describe("Asset or pair, such as BTC, ETH, BTC-USDT, or a Hyperliquid market such as kPEPE, xyz:TSLA or HYPE/USDC.");
  const marketCandleInterval = z
    .enum(MARKET_CANDLE_INTERVALS)
    .default("1h")
    .describe("Candle interval aligned to UTC.");
  const marketCandleLimit = z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(24)
    .describe("Number of most recent candle intervals, up to 100.");
  const closedOnlySchema = z
    .boolean()
    .default(true)
    .describe("True excludes the current unfinished candle. Set to false to include it.");

  const getExchangeCandles = tool({
    description:
      "Fetch recent OHLCV candles, oldest first, from any of the 10 supported crypto exchanges, with a summary of price change, range, base volume and missing intervals. Hyperliquid is the default.",
    inputSchema: z.object({
      exchange: exchangeEnum.default("hyperliquid"),
      symbol: candleSymbol,
      interval: marketCandleInterval,
      limit: marketCandleLimit,
      closedOnly: closedOnlySchema,
    }),
    execute: async ({ exchange, symbol, interval, limit, closedOnly }) =>
      readable(() => fetchExchangeCandles(exchange, symbol, { interval, limit, closedOnly, timeoutMs })),
  });

  const compareCrossExchangeCandlesTool = tool({
    description:
      "Compare OHLCV candles and price changes over the same UTC window across up to 10 crypto exchanges: Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken and HTX. Returns summaries by default and reports failed exchanges separately. Hyperliquid uses perpetual markets and the other exchanges use spot markets.",
    inputSchema: z.object({
      symbol: candleSymbol,
      exchanges: z
        .array(exchangeEnum)
        .optional()
        .describe("Optional subset of exchanges to compare. Defaults to all configured exchanges."),
      interval: marketCandleInterval,
      limit: marketCandleLimit,
      closedOnly: closedOnlySchema,
      includeCandles: z
        .boolean()
        .default(false)
        .describe("Include the individual candles for each exchange as well as the summaries."),
    }),
    execute: async ({ symbol, exchanges, interval, limit, closedOnly, includeCandles }) =>
      readable(() =>
        compareCrossExchangeCandles({
          symbol,
          exchanges: exchanges && exchanges.length > 0 ? dedupeExchanges(exchanges) : defaultExchanges,
          interval,
          limit,
          closedOnly,
          includeCandles,
          timeoutMs,
        }),
      ),
  });

  return {
    listSupportedExchanges,
    getCrossExchangeQuotes,
    getOrderBookDepth,
    compareOrderBookDepth,
    getHyperliquidPerpSnapshot,
    getHyperliquidFundingRates,
    getHyperliquidCandles,
    getHyperliquidAccountSummary,
    getExchangeCandles,
    compareCrossExchangeCandles: compareCrossExchangeCandlesTool,
  };
}

export type CryptoMarketToolSet = ReturnType<typeof createCryptoMarketTools>;

const defaultTools = createCryptoMarketTools();

export const listSupportedExchangesTool = defaultTools.listSupportedExchanges;
export const getCrossExchangeQuotesTool = defaultTools.getCrossExchangeQuotes;
export const getOrderBookDepthTool = defaultTools.getOrderBookDepth;
export const compareOrderBookDepthTool = defaultTools.compareOrderBookDepth;
export const getHyperliquidPerpSnapshotTool = defaultTools.getHyperliquidPerpSnapshot;
export const getHyperliquidFundingRatesTool = defaultTools.getHyperliquidFundingRates;
export const getHyperliquidCandlesTool = defaultTools.getHyperliquidCandles;
export const getHyperliquidAccountSummaryTool = defaultTools.getHyperliquidAccountSummary;
export const getExchangeCandlesTool = defaultTools.getExchangeCandles;
export const compareCrossExchangeCandlesTool = defaultTools.compareCrossExchangeCandles;
