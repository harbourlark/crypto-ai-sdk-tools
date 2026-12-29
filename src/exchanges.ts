import {
  RestClient as HyperliquidClient,
  type Candle,
  type GetCandlesRequest,
  type PerpAccountSummaryResponse,
} from "@siebly/hyperliquid-api";
import { MainClient as BinanceClient } from "binance";
import { RestClientV5 as BybitClient } from "bybit-api";
import { RestClient as OkxClient } from "okx-api";
import { RestClientV2 as BitgetClient } from "bitget-api";
import { SpotClient as KucoinSpotClient } from "kucoin-api";
import { RestClient as GateClient } from "gateio-api";
import { CBAdvancedTradeClient } from "coinbase-api";
import { SpotClient as KrakenSpotClient } from "@siebly/kraken-api";
import { SpotClient as HtxSpotClient } from "@siebly/htx-api";
import type {
  BookLevel,
  ExchangeDescriptor,
  ExchangeId,
  HyperliquidPerpSnapshot,
  NormalizedCandle,
  NormalizedOrderBook,
} from "./types.js";
import {
  cexBaseFromSymbol,
  hyperliquidDexOf,
  hyperliquidMarketLabel,
  resolveHyperliquidAsset,
} from "./hyperliquid-coins.js";

export const DEFAULT_TIMEOUT_MS = 10_000;

export const EXCHANGE_DESCRIPTORS: readonly ExchangeDescriptor[] = [
  {
    id: "hyperliquid",
    name: "Hyperliquid",
    marketFormat: "BTC-PERP",
    sdk: "@siebly/hyperliquid-api",
    capabilities: [
      "quotes",
      "orderbook_depth",
      "perp_funding_and_oi",
      "candles",
      "account_summary",
    ],
  },
  {
    id: "binance",
    name: "Binance",
    marketFormat: "BTCUSDT",
    sdk: "binance",
    capabilities: ["quotes", "orderbook_depth", "candles"],
  },
  {
    id: "bybit",
    name: "Bybit",
    marketFormat: "BTCUSDT",
    sdk: "bybit-api",
    capabilities: ["quotes", "orderbook_depth", "candles"],
  },
  {
    id: "okx",
    name: "OKX",
    marketFormat: "BTC-USDT",
    sdk: "okx-api",
    capabilities: ["quotes", "orderbook_depth", "candles"],
  },
  {
    id: "bitget",
    name: "Bitget",
    marketFormat: "BTCUSDT",
    sdk: "bitget-api",
    capabilities: ["quotes", "orderbook_depth", "candles"],
  },
  {
    id: "kucoin",
    name: "KuCoin",
    marketFormat: "BTC-USDT",
    sdk: "kucoin-api",
    capabilities: ["quotes", "orderbook_depth", "candles"],
  },
  {
    id: "gate",
    name: "Gate.io",
    marketFormat: "BTC_USDT",
    sdk: "gateio-api",
    capabilities: ["quotes", "orderbook_depth", "candles"],
  },
  {
    id: "coinbase",
    name: "Coinbase",
    marketFormat: "BTC-USD",
    sdk: "coinbase-api",
    capabilities: ["quotes", "orderbook_depth", "candles"],
  },
  {
    id: "kraken",
    name: "Kraken",
    marketFormat: "XBTUSD",
    sdk: "@siebly/kraken-api",
    capabilities: ["quotes", "orderbook_depth", "candles"],
  },
  {
    id: "htx",
    name: "HTX",
    marketFormat: "btcusdt",
    sdk: "@siebly/htx-api",
    capabilities: ["quotes", "orderbook_depth", "candles"],
  },
];

let hyperliquidClient: HyperliquidClient | undefined;
let binanceClient: BinanceClient | undefined;
let bybitClient: BybitClient | undefined;
let okxClient: OkxClient | undefined;
let bitgetClient: BitgetClient | undefined;
let kucoinClient: KucoinSpotClient | undefined;
let gateClient: GateClient | undefined;
let coinbaseClient: CBAdvancedTradeClient | undefined;
let krakenClient: KrakenSpotClient | undefined;
let htxClient: HtxSpotClient | undefined;

function getHyperliquidClient(): HyperliquidClient {
  hyperliquidClient ??= new HyperliquidClient();
  return hyperliquidClient;
}
function getBinanceClient(): BinanceClient {
  binanceClient ??= new BinanceClient();
  return binanceClient;
}
function getBybitClient(): BybitClient {
  bybitClient ??= new BybitClient();
  return bybitClient;
}
function getOkxClient(): OkxClient {
  okxClient ??= new OkxClient();
  return okxClient;
}
function getBitgetClient(): BitgetClient {
  bitgetClient ??= new BitgetClient();
  return bitgetClient;
}
function getKucoinClient(): KucoinSpotClient {
  kucoinClient ??= new KucoinSpotClient();
  return kucoinClient;
}
function getGateClient(): GateClient {
  gateClient ??= new GateClient();
  return gateClient;
}
function getCoinbaseClient(): CBAdvancedTradeClient {
  coinbaseClient ??= new CBAdvancedTradeClient();
  return coinbaseClient;
}
function getKrakenClient(): KrakenSpotClient {
  krakenClient ??= new KrakenSpotClient();
  return krakenClient;
}
function getHtxClient(): HtxSpotClient {
  htxClient ??= new HtxSpotClient();
  return htxClient;
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function parseTupleLevels(
  rows: ReadonlyArray<ReadonlyArray<string | number>>,
): BookLevel[] {
  const levels: BookLevel[] = [];
  for (const row of rows) {
    const price = Number(row[0]);
    const size = Number(row[1]);
    if (Number.isFinite(price) && Number.isFinite(size) && price > 0 && size > 0) {
      levels.push({ price, size });
    }
  }
  return levels;
}

function finalizeBook(
  exchange: ExchangeId,
  market: string,
  symbol: string,
  rawBids: BookLevel[],
  rawAsks: BookLevel[],
  started: number,
): NormalizedOrderBook {
  const bids = rawBids.filter((l) => Number.isFinite(l.price) && Number.isFinite(l.size) && l.price > 0 && l.size > 0);
  const asks = rawAsks.filter((l) => Number.isFinite(l.price) && Number.isFinite(l.size) && l.price > 0 && l.size > 0);

  if (bids.length === 0 || asks.length === 0) {
    throw new Error(`Empty order book returned for ${market} on ${exchange}`);
  }

  bids.sort((a, b) => b.price - a.price);
  asks.sort((a, b) => a.price - b.price);

  return {
    exchange,
    market,
    symbol,
    bids,
    asks,
    latencyMs: Math.round(performance.now() - started),
    timestampMs: Date.now(),
  };
}

export function normalizeBase(symbol: string): string {
  const base = symbol
    .trim()
    .toUpperCase()
    .replace(/[-/_]?(USDT|USDC|USD|PERP)$/, "");
  if (!base) {
    throw new Error(`Invalid empty symbol: "${symbol}"`);
  }
  return base;
}

export async function fetchExchangeOrderBook(
  exchange: ExchangeId,
  rawSymbol: string,
  depth = 50,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<NormalizedOrderBook> {
  // Keep the raw symbol: Hyperliquid spot pairs (PURR/USDC), spot indexes (@107) and
  // HIP-3 coins (xyz:TSLA) are resolved below, and the other exchanges derive their base asset.
  const base = rawSymbol.trim();
  const started = performance.now();

  const run = async (): Promise<NormalizedOrderBook> => {
    let cexBase = base;
    if (exchange !== "hyperliquid") {
      const derived = cexBaseFromSymbol(base);
      if (derived === null) {
        throw new Error(
          `"${base}" is a Hyperliquid-only market (HIP-3 coin, spot index or outcome). Query it with exchange "hyperliquid".`,
        );
      }
      cexBase = derived;
    }
    switch (exchange) {
      case "hyperliquid": {
        const client = getHyperliquidClient();
        const asset = await resolveHyperliquidAsset(base);
        const coin = asset.canonicalName;
        const book = await client.getOrderBook({ coin });
        if (!book || !book.levels) {
          throw new Error(`No order book returned for ${coin} on Hyperliquid`);
        }
        const [rawBids, rawAsks] = book.levels;
        return finalizeBook(
          exchange,
          hyperliquidMarketLabel(asset),
          coin,
          rawBids.map((l) => ({ price: Number(l.px), size: Number(l.sz) })),
          rawAsks.map((l) => ({ price: Number(l.px), size: Number(l.sz) })),
          started,
        );
      }

      case "binance": {
        const client = getBinanceClient();
        const market = `${cexBase}USDT`;
        const book = await client.getOrderBook({
          symbol: market,
          limit: Math.min(depth, 500),
        });
        return finalizeBook(
          exchange,
          market,
          cexBase,
          parseTupleLevels(book.bids),
          parseTupleLevels(book.asks),
          started,
        );
      }

      case "bybit": {
        const client = getBybitClient();
        const market = `${cexBase}USDT`;
        const res = await client.getOrderbook({
          category: "spot",
          symbol: market,
          limit: Math.min(depth, 200),
        });
        if (res.retCode !== 0 || !Array.isArray(res.result?.b) || !Array.isArray(res.result?.a)) {
          throw new Error(
            `No order book returned for ${market} on Bybit: ${res.retMsg} (code ${res.retCode})`,
          );
        }
        return finalizeBook(
          exchange,
          market,
          cexBase,
          parseTupleLevels(res.result.b),
          parseTupleLevels(res.result.a),
          started,
        );
      }

      case "okx": {
        const client = getOkxClient();
        const market = `${cexBase}-USDT`;
        const books = await client.getOrderBook({
          instId: market,
          sz: String(Math.min(depth, 400)),
        });
        const first = books[0];
        if (!first) {
          throw new Error(`No order book returned for ${market} on OKX`);
        }
        return finalizeBook(
          exchange,
          market,
          cexBase,
          parseTupleLevels(first.bids),
          parseTupleLevels(first.asks),
          started,
        );
      }

      case "bitget": {
        const client = getBitgetClient();
        const market = `${cexBase}USDT`;
        const res = await client.getSpotOrderBookDepth({
          symbol: market,
          type: "step0",
          limit: String(Math.min(depth, 150)),
        });
        return finalizeBook(
          exchange,
          market,
          cexBase,
          parseTupleLevels(res.data.bids),
          parseTupleLevels(res.data.asks),
          started,
        );
      }

      case "kucoin": {
        const client = getKucoinClient();
        const market = `${cexBase}-USDT`;
        const res = await client.getOrderBookLevel100({ symbol: market });
        if (!res.data || !Array.isArray(res.data.bids) || !Array.isArray(res.data.asks)) {
          throw new Error(`No order book returned for ${market} on KuCoin`);
        }
        return finalizeBook(
          exchange,
          market,
          cexBase,
          parseTupleLevels(res.data.bids),
          parseTupleLevels(res.data.asks),
          started,
        );
      }

      case "gate": {
        const client = getGateClient();
        const market = `${cexBase}_USDT`;
        const book = await client.getSpotOrderBook({
          currency_pair: market,
          limit: Math.min(depth, 100),
        });
        return finalizeBook(
          exchange,
          market,
          cexBase,
          parseTupleLevels(book.bids),
          parseTupleLevels(book.asks),
          started,
        );
      }

      case "coinbase": {
        const client = getCoinbaseClient();
        const market = `${cexBase}-USD`;
        const res = await client.getPublicProductBook({
          product_id: market,
          limit: Math.min(depth, 200),
        });
        return finalizeBook(
          exchange,
          market,
          cexBase,
          res.pricebook.bids.map((l) => ({
            price: Number(l.price),
            size: Number(l.size),
          })),
          res.pricebook.asks.map((l) => ({
            price: Number(l.price),
            size: Number(l.size),
          })),
          started,
        );
      }

      case "kraken": {
        const client = getKrakenClient();
        const krakenBase = cexBase === "BTC" ? "XBT" : cexBase;
        const market = `${krakenBase}USD`;
        const res = await client.getOrderBook({
          pair: market,
          count: Math.min(depth, 500),
        });
        const pairKey = Object.keys(res.result)[0];
        if (!pairKey) {
          throw new Error(`No order book returned for ${market} on Kraken`);
        }
        const book = res.result[pairKey];
        return finalizeBook(
          exchange,
          pairKey,
          cexBase,
          parseTupleLevels(book.bids),
          parseTupleLevels(book.asks),
          started,
        );
      }

      case "htx": {
        const client = getHtxClient();
        const market = `${cexBase.toLowerCase()}usdt`;
        const res = await client.getMarketDepth({
          symbol: market,
          type: "step0",
          depth: 20,
        });
        return finalizeBook(
          exchange,
          market.toUpperCase(),
          cexBase,
          parseTupleLevels(res.tick.bids),
          parseTupleLevels(res.tick.asks),
          started,
        );
      }
    }
  };

  return withTimeout(run(), timeoutMs, `${exchange} order book (${base})`);
}

type PerpBook = Awaited<ReturnType<HyperliquidClient["getPerpAssetContexts"]>>;

async function loadPerpBook(dex: string | null): Promise<PerpBook> {
  return dex
    ? getHyperliquidClient().getPerpAssetContexts({ dex })
    : getHyperliquidClient().getPerpAssetContexts();
}

async function listHip3DexNames(): Promise<string[]> {
  const dexes = await getHyperliquidClient().getPerpDexs();
  return dexes.flatMap((dex) => (dex ? [dex.name] : []));
}

/**
 * Hyperliquid perpetual contexts. With no coins, returns every active market on the
 * default DEX and on every HIP-3 builder DEX, leaving out delisted markets. With coins,
 * each coin is resolved through the SDK resolveAsset() (KPEPE -> kPEPE, XYZ:TSLA -> xyz:TSLA)
 * and looked up on its own DEX; delisted markets are returned when asked for by name.
 * Spot markets and outcomes are skipped. Unknown coins raise an error naming the coin.
 */
export async function fetchHyperliquidPerps(
  coins?: string[],
  limit = 15,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<HyperliquidPerpSnapshot[]> {
  const requested = (coins ?? []).map((c) => c.trim()).filter((c) => c.length > 0);
  const wanted = new Set<string>();
  for (const coin of requested) {
    const asset = await resolveHyperliquidAsset(coin);
    if (asset.kind === "perp" || asset.kind === "hip3") {
      wanted.add(asset.canonicalName);
    }
  }
  if (requested.length > 0 && wanted.size === 0) {
    throw new Error(
      `None of the requested coins (${requested.join(", ")}) is a Hyperliquid perpetual. Spot markets have no funding or open interest; use getOrderBookDepth or getHyperliquidCandles for spot.`,
    );
  }

  const rows: HyperliquidPerpSnapshot[] = [];
  const collect = ([meta, contexts]: PerpBook, filter: ReadonlySet<string> | null): void => {
    meta.universe.forEach((asset, index) => {
      const ctx = contexts[index];
      if (!asset || !ctx) return;
      if (filter ? !filter.has(asset.name) : asset.isDelisted === true) return;
      const fundingRate1h = Number(ctx.funding);
      rows.push({
        coin: asset.name,
        midPrice: ctx.midPx ? Number(ctx.midPx) : null,
        markPrice: Number(ctx.markPx),
        oraclePrice: Number(ctx.oraclePx),
        fundingRate1h,
        fundingRateAnnualisedPct: Math.round(fundingRate1h * 24 * 365 * 100 * 100) / 100,
        openInterest: Number(ctx.openInterest),
        dayNotionalVolumeUsd: Math.round(Number(ctx.dayNtlVlm)),
      });
    });
  };

  const load = async (): Promise<void> => {
    if (wanted.size === 0) {
      const dexNames = await listHip3DexNames().catch(() => [] as string[]);
      const books = await Promise.all([
        loadPerpBook(null),
        ...dexNames.map((dex) => loadPerpBook(dex).catch(() => null)),
      ]);
      for (const book of books) {
        if (book) collect(book, null);
      }
      return;
    }

    const dexes = new Set<string | null>();
    for (const coin of wanted) dexes.add(hyperliquidDexOf(coin));
    const books = await Promise.all(
      [...dexes].map(async (dex) => loadPerpBook(dex).catch(() => null)),
    );
    for (const book of books) {
      if (book) collect(book, wanted);
    }
  };

  await withTimeout(load(), timeoutMs, "Hyperliquid perp asset contexts");

  rows.sort((a, b) => b.dayNotionalVolumeUsd - a.dayNotionalVolumeUsd);
  return rows.slice(0, limit);
}

const INTERVAL_MS: Record<GetCandlesRequest["interval"], number> = {
  "1m": 60_000,
  "3m": 180_000,
  "5m": 300_000,
  "15m": 900_000,
  "30m": 1_800_000,
  "1h": 3_600_000,
  "2h": 7_200_000,
  "4h": 14_400_000,
  "8h": 28_800_000,
  "12h": 43_200_000,
  "1d": 86_400_000,
  "3d": 259_200_000,
  "1w": 604_800_000,
  "1M": 2_592_000_000,
};

export async function fetchHyperliquidCandles(
  coin: string,
  interval: GetCandlesRequest["interval"] = "1h",
  limit = 24,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<NormalizedCandle[]> {
  const client = getHyperliquidClient();
  const base = (await resolveHyperliquidAsset(coin)).canonicalName;
  const endTime = Date.now();
  const startTime = endTime - INTERVAL_MS[interval] * Math.max(limit, 1);

  const candles: Candle[] = await withTimeout(
    client.getCandles({
      coin: base,
      interval,
      startTime,
      endTime,
    }),
    timeoutMs,
    `Hyperliquid candles (${base} ${interval})`,
  );

  return candles.slice(-limit).map((c) => ({
    openTimeIso: new Date(c.t).toISOString(),
    closeTimeIso: new Date(c.T).toISOString(),
    open: Number(c.o),
    high: Number(c.h),
    low: Number(c.l),
    close: Number(c.c),
    volume: Number(c.v),
    trades: c.n,
  }));
}

export async function fetchHyperliquidAccountSummary(
  userAddress: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<PerpAccountSummaryResponse> {
  const client = getHyperliquidClient();
  return withTimeout(
    client.getPerpAccountSummary({ user: userAddress }),
    timeoutMs,
    `Hyperliquid account summary (${userAddress})`,
  );
}

/** Drop the SDK library hint that tells callers to refresh asset metadata. */
export function cleanHyperliquidMessage(message: string): string {
  return message
    .replace(/\s*Call refreshAssetMetadata\(\) after a new listing\.?/g, "")
    .replace(/\s*Coin names are case-sensitive; try the upper-case symbol\.?/g, "")
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readMessage(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim().length > 0 && value !== "OK"
    ? value
    : undefined;
}

/**
 * Turn an exchange failure into a readable message. Several Siebly SDKs reject
 * with a plain response object rather than an Error, which String() would
 * render as "[object Object]".
 */
export function formatExchangeError(reason: unknown): string {
  if (reason instanceof Error) {
    return cleanHyperliquidMessage(reason.message);
  }
  if (typeof reason === "string") {
    return reason;
  }
  if (!isRecord(reason)) {
    return String(reason);
  }

  const messages: string[] = [];
  const push = (value: string | undefined): void => {
    if (value && !messages.includes(value)) {
      messages.push(value);
    }
  };

  for (const key of ["retMsg", "msg", "message", "error"]) {
    push(readMessage(reason, key));
  }
  if (isRecord(reason.body)) {
    for (const key of ["err-msg", "err_msg", "message", "msg"]) {
      push(readMessage(reason.body, key));
    }
  }

  if (messages.length === 0) {
    try {
      return JSON.stringify(reason) ?? "Unknown exchange error";
    } catch {
      return "Unknown exchange error";
    }
  }

  const code = reason.retCode ?? reason.code;
  const bodyCode = isRecord(reason.body)
    ? (reason.body["err-code"] ?? reason.body.code)
    : undefined;
  const shownCode = bodyCode ?? code;
  return typeof shownCode === "string" || typeof shownCode === "number"
    ? `${messages.join(": ")} (code ${String(shownCode)})`
    : messages.join(": ");
}
