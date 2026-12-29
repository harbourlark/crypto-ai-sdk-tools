import assert from "node:assert/strict";
import { createCryptoMarketTools, normalizeBase } from "../dist/index.js";

const toolContext = {
  toolCallId: "smoke-check",
  messages: [],
  context: {},
};

async function runTool(toolDef, input) {
  const result = await toolDef.execute(input, toolContext);
  if (result && typeof result === "object" && Symbol.asyncIterator in result) {
    let last;
    for await (const chunk of result) {
      last = chunk;
    }
    return last;
  }
  return result;
}

const checks = [];
async function check(name, fn) {
  const started = performance.now();
  await fn();
  const ms = Math.round(performance.now() - started);
  checks.push({ name, ms });
  console.log(`PASS [${ms}ms] ${name}`);
}

async function main() {
  const tools = createCryptoMarketTools({ timeoutMs: 12_000 });

  await check("listSupportedExchanges returns all 10 active exchanges", async () => {
    const res = await runTool(tools.listSupportedExchanges, {});
    assert.equal(res.count, 10);
    assert.equal(res.exchanges.length, 10);
    assert.ok(res.exchanges.some((e) => e.id === "hyperliquid" && e.sdk === "@siebly/hyperliquid-api"));
    assert.ok(res.exchanges.some((e) => e.id === "htx" && e.sdk === "@siebly/htx-api"));
  });

  await check("normalizeBase handles suffixes and rejects empty input", async () => {
    assert.equal(normalizeBase("btc-usdt"), "BTC");
    assert.equal(normalizeBase("ETH_PERP"), "ETH");
    assert.throws(() => normalizeBase("   "), /Invalid empty symbol/);
  });

  await check("getHyperliquidPerpSnapshot returns live BTC/ETH/SOL funding and OI", async () => {
    const res = await runTool(tools.getHyperliquidPerpSnapshot, {
      coins: ["BTC", "ETH", "SOL"],
      limit: 3,
    });
    assert.equal(res.exchange, "hyperliquid");
    assert.equal(res.count, 3);
    for (const m of res.markets) {
      assert.ok(Number.isFinite(m.markPrice) && m.markPrice > 0);
      assert.ok(Number.isFinite(m.fundingRate1h));
      assert.ok(Number.isFinite(m.dayNotionalVolumeUsd) && m.dayNotionalVolumeUsd > 0);
    }
  });

  await check("getHyperliquidFundingRates ranks live positive and negative funding markets", async () => {
    const res = await runTool(tools.getHyperliquidFundingRates, {
      limit: 5,
      minDayVolumeUsd: 1_000_000,
    });
    assert.equal(res.exchange, "hyperliquid");
    assert.ok(res.totalEligibleMarkets > 0);
    assert.ok(res.highestPositive.length + res.mostNegative.length > 0);
  });

  await check("getHyperliquidCandles returns live OHLCV bars", async () => {
    const res = await runTool(tools.getHyperliquidCandles, {
      coin: "BTC",
      interval: "1h",
      limit: 3,
    });
    assert.equal(res.coin, "BTC");
    assert.ok(res.count >= 1 && res.count <= 3);
    const bar = res.candles[0];
    assert.ok(bar.high >= bar.low && bar.open > 0 && bar.close > 0);
  });

  await check("getExchangeCandles and compareCrossExchangeCandles return aligned daily candles", async () => {
    const single = await runTool(tools.getExchangeCandles, {
      exchange: "hyperliquid", symbol: "BTC", interval: "1d", limit: 3, closedOnly: true,
    });
    assert.equal(single.count, 3);
    const res = await runTool(tools.compareCrossExchangeCandles, {
      symbol: "BTC", interval: "1d", limit: 3, closedOnly: true, includeCandles: false,
    });
    assert.deepEqual(res.errors, []);
    assert.equal(res.succeededCount, 10);
    assert.equal(res.alignedComparison.commonCandles, 3);
  });

  await check("getOrderBookDepth measures live Hyperliquid L2 depth and slippage", async () => {
    const res = await runTool(tools.getOrderBookDepth, {
      exchange: "hyperliquid",
      symbol: "BTC",
      bandBps: 10,
      notionalUsd: 50_000,
      depth: 50,
    });
    assert.equal(res.summary.exchange, "hyperliquid");
    assert.ok(res.summary.midPrice > 0);
    assert.ok(res.summary.bidDepthWithinBpsUsd > 0);
    assert.ok(res.summary.askDepthWithinBpsUsd > 0);
    assert.ok(res.summary.levelsLoaded.bids > 0 && res.summary.levelsLoaded.asks > 0);
  });

  await check("compareOrderBookDepth ranks live liquidity and slippage across venues", async () => {
    const res = await runTool(tools.compareOrderBookDepth, {
      symbol: "BTC",
      exchanges: ["hyperliquid", "coinbase", "kraken", "okx"],
      bandBps: 10,
      notionalUsd: 25_000,
      depth: 50,
    });
    assert.equal(res.queriedExchanges, 4);
    assert.ok(res.succeededCount >= 3, `Expected at least 3 live depth summaries, got ${res.succeededCount}`);
    assert.ok(res.deepestVenue !== null);
  });

  await check("getCrossExchangeQuotes deduplicates exchanges and fetches live quotes across venues", async () => {
    const res = await runTool(tools.getCrossExchangeQuotes, {
      symbol: "BTC",
      exchanges: ["hyperliquid", "binance", "hyperliquid", "coinbase", "kraken", "okx"],
    });
    assert.equal(res.queriedExchanges, 5);
    assert.ok(res.succeededCount >= 4, `Expected at least 4 live quotes, got ${res.succeededCount}`);
    assert.ok(res.crossVenueDispersionBps !== null && res.crossVenueDispersionBps >= 0);
  });

  await check("createCryptoMarketTools honours custom default exchanges option", async () => {
    const scoped = createCryptoMarketTools({
      exchanges: ["hyperliquid", "coinbase", "hyperliquid"],
      timeoutMs: 10_000,
    });
    const res = await runTool(scoped.getCrossExchangeQuotes, { symbol: "ETH" });
    assert.equal(res.queriedExchanges, 2);
    assert.ok(res.succeededCount >= 1);
  });

  await check("getHyperliquidAccountSummary queries a public 0x address", async () => {
    const res = await runTool(tools.getHyperliquidAccountSummary, {
      address: "0x0000000000000000000000000000000000000000",
    });
    assert.equal(res.exchange, "hyperliquid");
    assert.ok(Number.isFinite(res.accountValueUsd));
    assert.ok(Array.isArray(res.positions));
  });

  console.log(`\nAll ${checks.length}/${checks.length} live mainnet smoke checks passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
