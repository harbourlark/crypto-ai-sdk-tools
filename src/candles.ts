import { RestClient as HyperliquidClient } from "@siebly/hyperliquid-api";
import { MainClient as BinanceClient } from "binance";
import { RestClientV5 as BybitClient } from "bybit-api";
import { RestClient as OkxClient } from "okx-api";
import { RestClientV2 as BitgetClient } from "bitget-api";
import { SpotClient as KucoinSpotClient } from "kucoin-api";
import { RestClient as GateClient } from "gateio-api";
import { CBAdvancedTradeClient } from "coinbase-api";
import { SpotClient as KrakenSpotClient } from "@siebly/kraken-api";
import { SpotClient as HtxSpotClient } from "@siebly/htx-api";
import { DEFAULT_TIMEOUT_MS, formatExchangeError, withTimeout } from "./exchanges.js";
import {
  cexBaseFromSymbol,
  cleanMarketSymbol,
  hyperliquidMarketLabel,
  resolveHyperliquidAsset,
} from "./hyperliquid-coins.js";
import { ALL_EXCHANGES, type ExchangeId } from "./types.js";

export const MARKET_CANDLE_INTERVALS = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
export type MarketCandleInterval = (typeof MARKET_CANDLE_INTERVALS)[number];

const STEP_MS: Record<MarketCandleInterval, number> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
};

export interface MarketCandle {
  openTimeIso: string;
  /** End of the interval (exclusive), in UTC. */
  closeTimeIso: string;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Volume in units of the base asset. */
  volume: number;
  closed: boolean;
}

export interface MarketCandleOptions {
  interval?: MarketCandleInterval;
  limit?: number;
  /** Exclude the candle that is still open. Defaults to true. */
  closedOnly?: boolean;
  timeoutMs?: number;
}

export interface CandleSummary {
  open: number;
  high: number;
  low: number;
  close: number;
  changePct: number;
  rangePct: number;
  baseVolume: number;
}

export interface MarketCandleSeries {
  exchange: ExchangeId;
  market: string;
  quote: "USDC" | "USDT" | "USD" | null;
  interval: MarketCandleInterval;
  windowStartIso: string;
  windowEndIso: string;
  count: number;
  missingCandles: number;
  summary: CandleSummary | null;
  candles: MarketCandle[];
}

export interface CrossExchangeCandleOptions extends MarketCandleOptions {
  symbol?: string;
  exchanges?: readonly ExchangeId[];
  includeCandles?: boolean;
}

export interface CrossExchangeCandleVenue extends Omit<MarketCandleSeries, "candles"> {
  candles?: MarketCandle[];
}

export interface CrossExchangeCandlesResult {
  symbol: string;
  interval: MarketCandleInterval;
  closedOnly: boolean;
  queriedExchanges: number;
  succeededCount: number;
  alignedComparison: {
    firstOpenTimeIso: string;
    lastOpenTimeIso: string;
    commonCandles: number;
    closeDispersionBps: number;
    venues: Array<{
      exchange: ExchangeId;
      quote: MarketCandleSeries["quote"];
      open: number;
      close: number;
      changePct: number;
      differenceFromMedianBps: number;
    }>;
  } | null;
  venues: CrossExchangeCandleVenue[];
  errors: Array<{ exchange: ExchangeId; error: string }>;
}

interface RawCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

type Numeric = string | number | undefined;

function raw(
  time: Numeric,
  multiplier: number,
  open: Numeric,
  high: Numeric,
  low: Numeric,
  close: Numeric,
  volume: Numeric,
): RawCandle {
  const values = [time, open, high, low, close, volume];
  if (values.some((v) => v === undefined || v === null || (typeof v === "string" && v.trim() === ""))) {
    throw new Error("Exchange returned a candle with missing values");
  }
  return {
    time: Number(time) * multiplier,
    open: Number(open),
    high: Number(high),
    low: Number(low),
    close: Number(close),
    volume: Number(volume),
  };
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function iso(time: number): string {
  return new Date(time).toISOString();
}

const clients: {
  hyperliquid?: HyperliquidClient;
  binance?: BinanceClient;
  bybit?: BybitClient;
  okx?: OkxClient;
  bitget?: BitgetClient;
  kucoin?: KucoinSpotClient;
  gate?: GateClient;
  coinbase?: CBAdvancedTradeClient;
  kraken?: KrakenSpotClient;
  htx?: HtxSpotClient;
} = {};

type Params<F extends (arg: never) => unknown> = Parameters<F>[0];

interface Window {
  start: number;
  end: number;
  now: number;
}

interface Loaded {
  market: string;
  quote: MarketCandleSeries["quote"];
  rows: RawCandle[];
}

function windowFor(interval: MarketCandleInterval, limit: number, closedOnly: boolean, now: number): Window {
  const step = STEP_MS[interval];
  const current = Math.floor(now / step) * step;
  const end = closedOnly ? current : current + step;
  return { start: end - limit * step, end, now };
}

async function loadCoinbase(
  market: string,
  interval: MarketCandleInterval,
  window: Window,
): Promise<RawCandle[]> {
  clients.coinbase ??= new CBAdvancedTradeClient();
  const client = clients.coinbase;
  const granMap: Record<MarketCandleInterval, Params<CBAdvancedTradeClient["getPublicProductCandles"]>["granularity"]> = {
    "1m": "ONE_MINUTE",
    "5m": "FIVE_MINUTE",
    "15m": "FIFTEEN_MINUTE",
    "1h": "ONE_HOUR",
    "4h": "TWO_HOUR",
    "1d": "ONE_DAY",
  };
  const sourceStep = interval === "4h" ? STEP_MS["1h"] * 2 : STEP_MS[interval];
  const pageSize = 300;
  const rows: RawCandle[] = [];
  const last = Math.min(window.end - sourceStep, Math.floor(window.now / sourceStep) * sourceStep);
  for (let start = window.start; start <= last; start += pageSize * sourceStep) {
    const end = Math.min(last, start + (pageSize - 1) * sourceStep);
    const res = await client.getPublicProductCandles({
      product_id: market,
      start: String(Math.floor(start / 1000)),
      end: String(Math.floor(end / 1000)),
      granularity: granMap[interval],
      limit: Math.floor((end - start) / sourceStep) + 1,
    });
    for (const c of res.candles ?? []) {
      rows.push(raw(c.start, 1000, c.open, c.high, c.low, c.close, c.volume));
    }
  }
  if (interval !== "4h") return rows;

  // Coinbase has no native 4-hour granularity, so combine two-hour candles on UTC boundaries.
  return aggregate(rows, STEP_MS["4h"]);
}

function aggregate(rows: RawCandle[], step: number): RawCandle[] {
  const groups = new Map<number, RawCandle>();
  for (const c of [...new Map(rows.map((r) => [r.time, r])).values()].sort((a, b) => a.time - b.time)) {
    const time = Math.floor(c.time / step) * step;
    const existing = groups.get(time);
    if (!existing) {
      groups.set(time, { ...c, time });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return [...groups.values()];
}

async function load(
  exchange: ExchangeId,
  symbol: string,
  interval: MarketCandleInterval,
  window: Window,
  limit: number,
): Promise<Loaded> {
  if (exchange === "hyperliquid") {
    clients.hyperliquid ??= new HyperliquidClient();
    const asset = await resolveHyperliquidAsset(symbol);
    const candles = await clients.hyperliquid.getCandles({
      coin: asset.canonicalName,
      interval,
      startTime: window.start,
      endTime: Math.min(window.now, window.end - 1),
    });
    return {
      market: hyperliquidMarketLabel(asset),
      quote: asset.kind === "perp" ? "USDC" : null,
      rows: candles.map((c) => raw(c.t, 1, c.o, c.h, c.l, c.c, c.v)),
    };
  }

  const base = cexBaseFromSymbol(symbol);
  if (base === null) {
    throw new Error(
      `"${symbol}" cannot be mapped to a market on ${exchange}. Query Hyperliquid-only markets with exchange "hyperliquid".`,
    );
  }
  const requestLimit = limit + 2;

  switch (exchange) {
    case "binance": {
      clients.binance ??= new BinanceClient();
      const market = `${base}USDT`;
      const rows = await clients.binance.getKlines({
        symbol: market,
        interval,
        startTime: window.start,
        endTime: window.end - 1,
        limit: requestLimit,
      });
      return { market, quote: "USDT", rows: rows.map((k) => raw(k[0], 1, k[1], k[2], k[3], k[4], k[5])) };
    }
    case "bybit": {
      clients.bybit ??= new BybitClient();
      const market = `${base}USDT`;
      const map: Record<MarketCandleInterval, Params<BybitClient["getKline"]>["interval"]> = {
        "1m": "1", "5m": "5", "15m": "15", "1h": "60", "4h": "240", "1d": "D",
      };
      const res = await clients.bybit.getKline({
        category: "spot",
        symbol: market,
        interval: map[interval],
        start: window.start,
        end: window.end - 1,
        limit: requestLimit,
      });
      if (res.retCode !== 0 || !Array.isArray(res.result?.list)) {
        throw new Error(`No candles returned for ${market} on Bybit: ${res.retMsg} (code ${res.retCode})`);
      }
      return { market, quote: "USDT", rows: res.result.list.map((k) => raw(k[0], 1, k[1], k[2], k[3], k[4], k[5])) };
    }
    case "okx": {
      clients.okx ??= new OkxClient();
      const market = `${base}-USDT`;
      const map: Record<MarketCandleInterval, Params<OkxClient["getCandles"]>["bar"]> = {
        "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1H", "4h": "4H", "1d": "1Dutc",
      };
      const rows = await clients.okx.getCandles({
        instId: market,
        bar: map[interval],
        after: String(window.end),
        limit: String(requestLimit),
      });
      return { market, quote: "USDT", rows: rows.map((k) => raw(k[0], 1, k[1], k[2], k[3], k[4], k[5])) };
    }
    case "bitget": {
      clients.bitget ??= new BitgetClient();
      const market = `${base}USDT`;
      const map: Record<MarketCandleInterval, Params<BitgetClient["getSpotCandles"]>["granularity"]> = {
        "1m": "1min", "5m": "5min", "15m": "15min", "1h": "1h", "4h": "4h", "1d": "1Dutc",
      };
      const res = await clients.bitget.getSpotCandles({
        symbol: market,
        granularity: map[interval],
        limit: String(requestLimit),
      });
      if (!Array.isArray(res.data)) throw new Error(`No candles returned for ${market} on Bitget`);
      return { market, quote: "USDT", rows: res.data.map((k) => raw(k[0], 1, k[1], k[2], k[3], k[4], k[5])) };
    }
    case "kucoin": {
      clients.kucoin ??= new KucoinSpotClient();
      const market = `${base}-USDT`;
      const map: Record<MarketCandleInterval, Params<KucoinSpotClient["getKlines"]>["type"]> = {
        "1m": "1min", "5m": "5min", "15m": "15min", "1h": "1hour", "4h": "4hour", "1d": "1day",
      };
      const res = await clients.kucoin.getKlines({
        symbol: market,
        type: map[interval],
        startAt: Math.floor(window.start / 1000),
        endAt: Math.floor(Math.min(window.now, window.end - 1) / 1000),
      });
      if (!Array.isArray(res.data)) throw new Error(`No candles returned for ${market} on KuCoin`);
      // KuCoin spot rows: [time s, open, close, high, low, base volume, turnover]
      return { market, quote: "USDT", rows: res.data.map((k) => raw(k[0], 1000, k[1], k[3], k[4], k[2], k[5])) };
    }
    case "gate": {
      clients.gate ??= new GateClient();
      const market = `${base}_USDT`;
      const rows = await clients.gate.getSpotCandles({
        currency_pair: market,
        interval,
        limit: requestLimit,
      });
      // Gate spot rows: [time s, quote volume, close, high, low, open, base volume, closed]
      return { market, quote: "USDT", rows: rows.map((k) => raw(k[0], 1000, k[5], k[3], k[4], k[2], k[6])) };
    }
    case "coinbase": {
      const market = `${base}-USD`;
      return { market, quote: "USD", rows: await loadCoinbase(market, interval, window) };
    }
    case "kraken": {
      clients.kraken ??= new KrakenSpotClient();
      const pair = `${base === "BTC" ? "XBT" : base}USD`;
      const map: Record<MarketCandleInterval, Params<KrakenSpotClient["getCandles"]>["interval"]> = {
        "1m": 1, "5m": 5, "15m": 15, "1h": 60, "4h": 240, "1d": 1440,
      };
      const res = await clients.kraken.getCandles({
        pair,
        interval: map[interval],
        since: Math.floor(window.start / 1000) - 1,
      });
      if (res.error?.length) throw new Error(`Kraken: ${res.error.join(", ")}`);
      const result = res.result ?? {};
      const key = Object.keys(result).find((k) => k !== "last");
      const data = key ? result[key] : undefined;
      if (!key || !Array.isArray(data)) throw new Error(`No candles returned for ${pair} on Kraken`);
      return { market: key, quote: "USD", rows: data.map((k) => raw(k[0], 1000, k[1], k[2], k[3], k[4], k[6])) };
    }
    case "htx": {
      clients.htx ??= new HtxSpotClient();
      const market = `${base.toLowerCase()}usdt`;
      const map: Record<MarketCandleInterval, Params<HtxSpotClient["getKlines"]>["period"]> = {
        "1m": "1min", "5m": "5min", "15m": "15min", "1h": "60min", "4h": "4hour", "1d": "4hour",
      };
      // HTX daily candles do not open at midnight UTC. Build UTC days from six 4-hour candles.
      const res = await clients.htx.getKlines({
        symbol: market,
        period: map[interval],
        size: interval === "1d" ? limit * 6 + 6 : requestLimit,
      });
      if (!Array.isArray(res.data)) throw new Error(`No candles returned for ${market} on HTX`);
      const rows = res.data.map((k) => raw(k.id, 1000, k.open, k.high, k.low, k.close, k.amount));
      return {
        market: market.toUpperCase(),
        quote: "USDT",
        rows: interval === "1d" ? aggregate(rows, STEP_MS["1d"]) : rows,
      };
    }
  }
}

function summarise(candles: readonly MarketCandle[]): CandleSummary | null {
  const first = candles[0];
  const last = candles[candles.length - 1];
  if (!first || !last) return null;
  let high = first.high;
  let low = first.low;
  let baseVolume = 0;
  for (const c of candles) {
    high = Math.max(high, c.high);
    low = Math.min(low, c.low);
    baseVolume += c.volume;
  }
  return {
    open: first.open,
    high,
    low,
    close: last.close,
    changePct: round(((last.close - first.open) / first.open) * 100),
    rangePct: round(((high - low) / first.open) * 100),
    baseVolume,
  };
}

function validate(options: MarketCandleOptions) {
  const interval = options.interval ?? "1h";
  const limit = options.limit ?? 24;
  const closedOnly = options.closedOnly ?? true;
  if (!MARKET_CANDLE_INTERVALS.includes(interval)) {
    throw new Error(`Unsupported candle interval "${String(interval)}". Use one of: ${MARKET_CANDLE_INTERVALS.join(", ")}.`);
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("Candle limit must be an integer between 1 and 100.");
  }
  if (typeof closedOnly !== "boolean") {
    throw new Error("closedOnly must be a boolean.");
  }
  return { interval, limit, closedOnly };
}

async function fetchSeries(
  exchange: ExchangeId,
  symbol: string,
  settings: ReturnType<typeof validate>,
  window: Window,
  timeoutMs: number,
): Promise<MarketCandleSeries> {
  const { interval, limit } = settings;
  const step = STEP_MS[interval];
  try {
    const loaded = await withTimeout(
      load(exchange, symbol, interval, window, limit),
      timeoutMs,
      `${exchange} candles (${symbol} ${interval})`,
    );
    const unique = new Map<number, MarketCandle>();
    for (const c of loaded.rows) {
      if (
        ![c.time, c.open, c.high, c.low, c.close, c.volume].every(Number.isFinite) ||
        c.open <= 0 || c.high <= 0 || c.low <= 0 || c.close <= 0 || c.volume < 0
      ) {
        throw new Error(`${exchange} returned an invalid candle for ${loaded.market}`);
      }
      if (c.time < window.start || c.time >= window.end) continue;
      unique.set(c.time, {
        openTimeIso: iso(c.time),
        closeTimeIso: iso(c.time + step),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
        closed: c.time + step <= window.now,
      });
    }
    if (unique.size === 0) {
      throw new Error(`No candles returned for ${loaded.market} on ${exchange}`);
    }
    const candles = [...unique.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
    return {
      exchange,
      market: loaded.market,
      quote: loaded.quote,
      interval,
      windowStartIso: iso(window.start),
      windowEndIso: iso(window.end),
      count: candles.length,
      missingCandles: Math.max(0, limit - candles.length),
      summary: summarise(candles),
      candles,
    };
  } catch (err) {
    throw new Error(formatExchangeError(err));
  }
}

/** Fetch recent OHLCV candles, oldest first, from one exchange. */
export async function fetchExchangeCandles(
  exchange: ExchangeId,
  symbol = "BTC",
  options: MarketCandleOptions = {},
): Promise<MarketCandleSeries> {
  if (!ALL_EXCHANGES.includes(exchange)) throw new Error(`Unsupported exchange "${String(exchange)}"`);
  const settings = validate(options);
  const cleaned = cleanMarketSymbol(symbol);
  const window = windowFor(settings.interval, settings.limit, settings.closedOnly, Date.now());
  return fetchSeries(exchange, cleaned, settings, window, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
}

/**
 * Compare the same UTC candle window across exchanges. The aligned comparison uses
 * only timestamps returned by every successful exchange.
 */
export async function compareCrossExchangeCandles(
  options: CrossExchangeCandleOptions = {},
): Promise<CrossExchangeCandlesResult> {
  const settings = validate(options);
  const symbol = cleanMarketSymbol(options.symbol ?? "BTC");
  const targets = [...new Set(options.exchanges?.length ? options.exchanges : ALL_EXCHANGES)];
  for (const exchange of targets) {
    if (!ALL_EXCHANGES.includes(exchange)) throw new Error(`Unsupported exchange "${String(exchange)}"`);
  }
  const window = windowFor(settings.interval, settings.limit, settings.closedOnly, Date.now());
  const settled = await Promise.allSettled(
    targets.map((exchange) =>
      fetchSeries(exchange, symbol, settings, window, options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    ),
  );

  const series: MarketCandleSeries[] = [];
  const errors: CrossExchangeCandlesResult["errors"] = [];
  settled.forEach((outcome, i) => {
    const exchange = targets[i];
    if (!exchange) return;
    if (outcome.status === "fulfilled") series.push(outcome.value);
    else errors.push({ exchange, error: formatExchangeError(outcome.reason) });
  });

  let alignedComparison: CrossExchangeCandlesResult["alignedComparison"] = null;
  const primary = series[0];
  if (primary && series.length >= 2) {
    const maps = series.map((s) => new Map(s.candles.map((c) => [c.openTimeIso, c])));
    const common = primary.candles
      .map((c) => c.openTimeIso)
      .filter((time) => maps.every((m) => m.has(time)));
    const firstTime = common[0];
    const lastTime = common[common.length - 1];
    if (firstTime && lastTime) {
      const values = series.flatMap((s, i) => {
        const first = maps[i]?.get(firstTime);
        const last = maps[i]?.get(lastTime);
        return first && last
          ? [{
              exchange: s.exchange,
              quote: s.quote,
              open: first.open,
              close: last.close,
              changePct: round(((last.close - first.open) / first.open) * 100),
            }]
          : [];
      });
      const closes = values.map((v) => v.close).sort((a, b) => a - b);
      const mid = Math.floor(closes.length / 2);
      const median = closes.length % 2 === 1
        ? closes[mid]!
        : (closes[mid - 1]! + closes[mid]!) / 2;
      alignedComparison = {
        firstOpenTimeIso: firstTime,
        lastOpenTimeIso: lastTime,
        commonCandles: common.length,
        closeDispersionBps: round(((closes[closes.length - 1]! - closes[0]!) / median) * 10_000),
        venues: values.map((v) => ({
          ...v,
          differenceFromMedianBps: round(((v.close - median) / median) * 10_000),
        })),
      };
    }
  }

  return {
    symbol,
    interval: settings.interval,
    closedOnly: settings.closedOnly,
    queriedExchanges: targets.length,
    succeededCount: series.length,
    alignedComparison,
    venues: series.map(({ candles, ...rest }) =>
      options.includeCandles ? { ...rest, candles } : rest,
    ),
    errors,
  };
}
