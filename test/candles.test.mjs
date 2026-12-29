import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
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
import {
  ALL_EXCHANGES,
  compareCrossExchangeCandles,
  createCryptoMarketTools,
  fetchExchangeCandles,
} from "../dist/index.js";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-29T12:30:00.000Z");
const CURRENT = Date.parse("2026-12-29T12:00:00.000Z");
const context = { toolCallId: "candle-test", messages: [], context: {} };

// Each row is time, open, high, low, close, base volume.
function rows(start, step, count) {
  return Array.from({ length: count }, (_, i) => {
    const open = 100 + i;
    return [start + i * step, open, open + 5, open - 2, open + 1, 3];
  });
}

let data;
beforeEach(() => {
  mock.method(Date, "now", () => NOW);
  data = rows(CURRENT - 3 * HOUR, HOUR, 4);
});
afterEach(() => mock.restoreAll());

function fixtureAll() {
  const ms = () => data.map((r) => r.map(String));
  const sec = () => data.map((r) => [String(r[0] / 1000), ...r.slice(1).map(String)]);
  mock.method(HyperliquidClient.prototype, "resolveAsset", async (coin) => ({
    canonicalName: coin,
    kind: "perp",
  }));
  mock.method(HyperliquidClient.prototype, "getCandles", async () =>
    data.map(([t, o, h, l, c, v]) => ({ t, o: String(o), h: String(h), l: String(l), c: String(c), v: String(v), n: 1 })),
  );
  mock.method(BinanceClient.prototype, "getKlines", async () => ms());
  mock.method(BybitClient.prototype, "getKline", async () => ({ retCode: 0, result: { list: ms().reverse() } }));
  mock.method(OkxClient.prototype, "getCandles", async () => ms().reverse());
  mock.method(BitgetClient.prototype, "getSpotCandles", async () => ({ data: ms() }));
  mock.method(KucoinSpotClient.prototype, "getKlines", async () => ({
    data: [...data].reverse().map(([t, o, h, l, c, v]) => [String(t / 1000), String(o), String(c), String(h), String(l), String(v), "999"]),
  }));
  mock.method(GateClient.prototype, "getSpotCandles", async () =>
    sec().map(([t, o, h, l, c, v]) => [t, "999", c, h, l, o, v, "true"]),
  );
  mock.method(CBAdvancedTradeClient.prototype, "getPublicProductCandles", async () => ({
    candles: [...data].reverse().map(([t, o, h, l, c, v]) => ({
      start: String(t / 1000), open: String(o), high: String(h), low: String(l), close: String(c), volume: String(v),
    })),
  }));
  mock.method(KrakenSpotClient.prototype, "getCandles", async () => ({
    error: [],
    result: { last: 1, XXBTZUSD: data.map(([t, o, h, l, c, v]) => [t / 1000, String(o), String(h), String(l), String(c), "999", String(v), 1]) },
  }));
  mock.method(HtxSpotClient.prototype, "getKlines", async () => ({
    data: [...data].reverse().map(([t, open, high, low, close, amount]) => ({ id: t / 1000, open, high, low, close, amount, vol: 999 })),
  }));
}

describe("cross-exchange candles", () => {
  it("normalises all 10 exchanges and compares the same closed UTC window", async () => {
    fixtureAll();
    const result = await compareCrossExchangeCandles({ symbol: "BTC", limit: 3, includeCandles: true });
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.venues.map((v) => v.exchange), [...ALL_EXCHANGES]);
    for (const venue of result.venues) {
      assert.equal(venue.count, 3, venue.exchange);
      assert.equal(venue.missingCandles, 0, venue.exchange);
      assert.deepEqual(
        venue.candles.map((c) => [c.openTimeIso, c.open, c.high, c.low, c.close, c.volume, c.closed]),
        data.slice(0, 3).map(([t, o, h, l, c, v]) => [new Date(t).toISOString(), o, h, l, c, v, true]),
        venue.exchange,
      );
      assert.deepEqual(venue.summary, {
        open: 100, high: 107, low: 98, close: 103, changePct: 3, rangePct: 9, baseVolume: 9,
      });
    }
    assert.equal(result.alignedComparison.commonCandles, 3);
    assert.equal(result.alignedComparison.closeDispersionBps, 0);
  });

  it("includes the unfinished candle when requested", async () => {
    fixtureAll();
    const result = await fetchExchangeCandles("binance", "BTC", { limit: 3, closedOnly: false });
    assert.deepEqual(result.candles.map((c) => c.closed), [true, true, false]);
    assert.equal(result.candles.at(-1).openTimeIso, new Date(CURRENT).toISOString());
  });

  it("reports gaps and per-exchange failures while aligning the remaining data", async () => {
    fixtureAll();
    mock.method(BinanceClient.prototype, "getKlines", async () => {
      const kept = [data[2], data[0], data[2]];
      return kept.map((r) => r.map(String));
    });
    mock.method(BybitClient.prototype, "getKline", async () => {
      throw { retCode: 10001, retMsg: "Symbol Is Invalid" };
    });
    const tools = createCryptoMarketTools({ exchanges: ["hyperliquid", "binance", "bybit"] });
    const parsed = tools.compareCrossExchangeCandles.inputSchema.parse({ symbol: "BTC", limit: 3 });
    const result = await tools.compareCrossExchangeCandles.execute(parsed, context);
    assert.equal(result.queriedExchanges, 3);
    assert.equal(result.succeededCount, 2);
    assert.deepEqual(result.errors, [{ exchange: "bybit", error: "Symbol Is Invalid (code 10001)" }]);
    assert.equal(result.venues[1].missingCandles, 1);
    assert.equal(result.venues[1].candles, undefined);
    assert.equal(result.alignedComparison.commonCandles, 2);
    assert.equal(result.alignedComparison.lastOpenTimeIso, new Date(CURRENT - HOUR).toISOString());
  });

  it("builds Coinbase 4-hour candles and HTX daily candles on UTC boundaries", async () => {
    fixtureAll();
    const fourStart = Date.parse("2026-12-29T08:00:00.000Z");
    mock.method(CBAdvancedTradeClient.prototype, "getPublicProductCandles", async (p) => {
      assert.equal(p.granularity, "TWO_HOUR");
      return {
        candles: [
          { start: String((fourStart + 2 * HOUR) / 1000), open: "102", high: "110", low: "101", close: "108", volume: "4" },
          { start: String(fourStart / 1000), open: "100", high: "105", low: "99", close: "102", volume: "2" },
        ],
      };
    });
    const cb = await fetchExchangeCandles("coinbase", "BTC", { interval: "4h", limit: 1 });
    assert.deepEqual(cb.candles, [{
      openTimeIso: "2026-12-29T08:00:00.000Z",
      closeTimeIso: "2026-12-29T12:00:00.000Z",
      open: 100, high: 110, low: 99, close: 108, volume: 6, closed: true,
    }]);

    const day = Date.parse("2026-12-28T00:00:00.000Z");
    mock.method(HtxSpotClient.prototype, "getKlines", async (p) => {
      assert.equal(p.period, "4hour");
      assert.equal(p.symbol, "btcusdt");
      return {
        data: rows(day, 4 * HOUR, 6).reverse().map(([t, open, high, low, close, amount]) => ({
          id: t / 1000, open, high, low, close, amount,
        })),
      };
    });
    const htx = await fetchExchangeCandles("htx", "BTC", { interval: "1d", limit: 1 });
    assert.equal(htx.candles[0].openTimeIso, "2026-12-28T00:00:00.000Z");
    assert.equal(htx.candles[0].open, 100);
    assert.equal(htx.candles[0].close, 106);
    assert.equal(htx.candles[0].volume, 18);
  });

  it("rejects invalid inputs and malformed exchange data", async () => {
    fixtureAll();
    const tools = createCryptoMarketTools();
    assert.equal(tools.getExchangeCandles.inputSchema.safeParse({ limit: 101 }).success, false);
    assert.equal(tools.getExchangeCandles.inputSchema.safeParse({ interval: "2h" }).success, false);
    await assert.rejects(fetchExchangeCandles("binance", "BTC", { limit: 0 }), /between 1 and 100/);
    await assert.rejects(fetchExchangeCandles("binance", "xyz:TSLA"), /Hyperliquid/);
    mock.method(GateClient.prototype, "getSpotCandles", async () => [
      [String((CURRENT - HOUR) / 1000), "0", "bad", "1", "1", "1", "1"],
    ]);
    await assert.rejects(fetchExchangeCandles("gate", "BTC"), /invalid candle/);
    mock.method(OkxClient.prototype, "getCandles", () => new Promise(() => {}));
    await assert.rejects(fetchExchangeCandles("okx", "BTC", { timeoutMs: 10 }), /timed out/);
  });
});
