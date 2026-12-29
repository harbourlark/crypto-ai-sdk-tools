import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_EXCHANGES,
  EXCHANGE_DESCRIPTORS,
  bookToQuote,
  createCryptoMarketTools,
  normalizeBase,
  rankDepthComparison,
  rankHyperliquidFunding,
  summarizeDepth,
} from "../dist/index.js";

const toolContext = {
  toolCallId: "unit-test",
  messages: [],
  context: {},
};

function makeBook(exchange, bestBid, bestAsk, levelSize = 5) {
  return {
    exchange,
    market: exchange === "hyperliquid" ? "BTC-PERP" : "BTCUSDT",
    symbol: "BTC",
    bids: [
      { price: bestBid, size: levelSize },
      { price: bestBid - 10, size: levelSize * 2 },
      { price: bestBid - 50, size: levelSize * 4 },
    ],
    asks: [
      { price: bestAsk, size: levelSize },
      { price: bestAsk + 10, size: levelSize * 2 },
      { price: bestAsk + 50, size: levelSize * 4 },
    ],
    latencyMs: 42,
    timestampMs: 1_700_000_000_000,
  };
}

describe("normalizeBase", () => {
  it("strips common quote and perp suffixes and uppercases", () => {
    assert.equal(normalizeBase("btc"), "BTC");
    assert.equal(normalizeBase("btc-usdt"), "BTC");
    assert.equal(normalizeBase("ETH/USDC"), "ETH");
    assert.equal(normalizeBase("sol_perp"), "SOL");
    assert.equal(normalizeBase("  avax-usd  "), "AVAX");
  });

  it("throws on empty or quote-only symbols", () => {
    assert.throws(() => normalizeBase(""), /Invalid empty symbol/);
    assert.throws(() => normalizeBase("   "), /Invalid empty symbol/);
    assert.throws(() => normalizeBase("USDT"), /Invalid empty symbol/);
  });
});

describe("bookToQuote and summarizeDepth", () => {
  it("computes mid price and spread in bps", () => {
    const quote = bookToQuote(makeBook("hyperliquid", 99_990, 100_010));
    assert.equal(quote.exchange, "hyperliquid");
    assert.equal(quote.midPrice, 100_000);
    assert.equal(quote.spreadBps, 2);
  });

  it("measures band depth and buy/sell slippage accurately", () => {
    const book = makeBook("binance", 99_990, 100_010, 1);
    // 10 bps around 100,000 is [99,900, 100,100], covering all 3 levels (1 + 2 + 4 = 7 BTC)
    const summary = summarizeDepth(book, 10, 100_010);
    assert.equal(summary.buySlippageBps, 1);
    assert.ok(summary.sellSlippageBps !== null && summary.sellSlippageBps >= 1);
    assert.ok(summary.bidDepthWithinBpsUsd > 600_000);
    assert.ok(summary.askDepthWithinBpsUsd > 600_000);
  });

  it("returns null slippage when order size exceeds loaded book liquidity", () => {
    const book = makeBook("kraken", 99_990, 100_010, 0.01);
    const summary = summarizeDepth(book, 10, 50_000_000);
    assert.equal(summary.buySlippageBps, null);
    assert.equal(summary.sellSlippageBps, null);
  });
});

describe("rankDepthComparison", () => {
  it("ranks venues by lowest average slippage and identifies best buy, sell, and deepest venues", () => {
    const tight = summarizeDepth(makeBook("hyperliquid", 99_995, 100_005, 2), 10, 100_000);
    const deep = summarizeDepth(makeBook("binance", 99_980, 100_020, 10), 10, 100_000);
    const thin = summarizeDepth(makeBook("htx", 99_950, 100_050, 0.05), 10, 100_000);

    const ranked = rankDepthComparison([thin, deep, tight]);
    assert.equal(ranked.venues[0].exchange, "hyperliquid");
    assert.equal(ranked.bestBuyVenue, "hyperliquid");
    assert.equal(ranked.bestSellVenue, "hyperliquid");
    assert.equal(ranked.deepestVenue, "binance");
    assert.equal(ranked.venues[2].exchange, "htx");
  });
});

describe("rankHyperliquidFunding", () => {
  it("filters by minimum 24h volume and separates highest positive and most negative funding", () => {
    const sample = [
      { coin: "BTC", midPrice: 100000, markPrice: 100000, oraclePrice: 100000, fundingRate1h: 0.00005, fundingRateAnnualisedPct: 43.8, openInterest: 1000, dayNotionalVolumeUsd: 500_000_000 },
      { coin: "SOL", midPrice: 200, markPrice: 200, oraclePrice: 200, fundingRate1h: 0.00012, fundingRateAnnualisedPct: 105.12, openInterest: 2000, dayNotionalVolumeUsd: 120_000_000 },
      { coin: "DOGE", midPrice: 0.3, markPrice: 0.3, oraclePrice: 0.3, fundingRate1h: -0.00008, fundingRateAnnualisedPct: -70.08, openInterest: 3000, dayNotionalVolumeUsd: 50_000_000 },
      { coin: "ILLIQUID", midPrice: 1, markPrice: 1, oraclePrice: 1, fundingRate1h: 0.005, fundingRateAnnualisedPct: 4380, openInterest: 10, dayNotionalVolumeUsd: 50_000 },
    ];

    const ranked = rankHyperliquidFunding(sample, { limit: 2, minDayVolumeUsd: 1_000_000 });
    assert.equal(ranked.totalEligibleMarkets, 3);
    assert.deepEqual(ranked.highestPositive.map((m) => m.coin), ["SOL", "BTC"]);
    assert.deepEqual(ranked.mostNegative.map((m) => m.coin), ["DOGE"]);
  });
});

describe("createCryptoMarketTools", () => {
  it("exposes all 10 tools and all 10 active Siebly SDK exchanges", async () => {
    const tools = createCryptoMarketTools({
      exchanges: ["hyperliquid", "binance", "hyperliquid"],
      timeoutMs: -5,
    });

    assert.equal(Object.keys(tools).length, 10);
    assert.equal(ALL_EXCHANGES.length, 10);
    assert.equal(EXCHANGE_DESCRIPTORS.length, 10);

    const listed = await tools.listSupportedExchanges.execute({}, toolContext);
    assert.equal(listed.count, 10);
    assert.deepEqual(listed.defaultExchanges, ["hyperliquid", "binance"]);
    const sdks = new Set(listed.exchanges.map((e) => e.sdk));
    for (const expected of [
      "@siebly/hyperliquid-api",
      "binance",
      "bybit-api",
      "okx-api",
      "bitget-api",
      "kucoin-api",
      "gateio-api",
      "coinbase-api",
      "@siebly/kraken-api",
      "@siebly/htx-api",
    ]) {
      assert.ok(sdks.has(expected), `Missing expected Siebly SDK: ${expected}`);
    }
  });

  it("validates 0x wallet address format in getHyperliquidAccountSummary schema", () => {
    const tools = createCryptoMarketTools();
    const schema = tools.getHyperliquidAccountSummary.inputSchema;
    assert.equal(schema.safeParse({ address: "not-a-wallet" }).success, false);
    assert.equal(
      schema.safeParse({ address: "0x0000000000000000000000000000000000000000" }).success,
      true,
    );
  });
});
